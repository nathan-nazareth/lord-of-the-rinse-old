// Integration tests for the stock movement routes against a real Postgres.
// The unit suite mocks @lotr/db, so the balance guard and the row lock
// that serializes concurrent adjustments have no coverage against the
// real schema. Skips automatically when the test database is unreachable.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { signAdminToken } from '../lib/auth-token';
import {
  app,
  applyMigrations,
  client,
  reachable,
  resetTables,
  seedVariant,
} from '../test-utils/test-server';

const authHeader = `Bearer ${signAdminToken('admin')}`;

function postMovement(body: unknown) {
  return app.request('/api/admin/stock-movements', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: authHeader },
    body: JSON.stringify(body),
  });
}

describe.skipIf(!reachable)('admin stock movement routes (integration)', () => {
  beforeAll(async () => {
    await applyMigrations();
  });

  beforeEach(async () => {
    await resetTables();
  });

  afterAll(async () => {
    await client.end({ timeout: 5 });
  });

  it('records an adjustment and reflects it in the stock level', async () => {
    const variant = await seedVariant({ stock: 5 });

    const response = await postMovement({
      variantId: variant.id,
      quantity: 3,
      reason: 'Received a pallet',
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as { movement: { type: string; quantity: number } };
    expect(body.movement.type).toBe('adjustment');
    expect(body.movement.quantity).toBe(3);

    const level = await app.request(`/api/admin/stock-movements/stock-level/${variant.id}`, {
      headers: { Authorization: authHeader },
    });
    expect(level.status).toBe(200);
    const levelBody = (await level.json()) as { stock: number };
    expect(levelBody.stock).toBe(8);
  });

  it('refuses an adjustment that would drive the stock negative', async () => {
    const variant = await seedVariant({ stock: 2 });

    const response = await postMovement({
      variantId: variant.id,
      quantity: -5,
      reason: 'Damaged in transit',
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as { currentStock: number; requestedChange: number };
    expect(body.currentStock).toBe(2);
    expect(body.requestedChange).toBe(-5);

    const [count] = await client`select count(*)::int as n from stock_movements`;
    expect(count.n).toBe(1);
  });

  it('rejects an unknown variant and an invalid payload', async () => {
    const unknown = await postMovement({
      variantId: crypto.randomUUID(),
      quantity: 1,
      reason: 'Nope',
    });
    expect(unknown.status).toBe(404);

    const variant = await seedVariant();
    const zero = await postMovement({ variantId: variant.id, quantity: 0, reason: 'Nothing' });
    expect(zero.status).toBe(400);

    const noReason = await postMovement({ variantId: variant.id, quantity: 1, reason: '' });
    expect(noReason.status).toBe(400);
  });

  it('serializes concurrent adjustments so the balance never goes negative', async () => {
    const variant = await seedVariant({ stock: 5 });

    // Three adjustments of -3 each: only the first one fits in the
    // balance of 5. The row lock has to serialize them, otherwise all
    // three would observe the same starting balance and over-allocate.
    const responses = await Promise.all(
      Array.from({ length: 3 }, () =>
        postMovement({ variantId: variant.id, quantity: -3, reason: 'Concurrent write-off' }),
      ),
    );
    const statuses = responses.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 400, 400]);

    const [balance] = await client`
      select coalesce(sum(quantity), 0)::int as balance
      from stock_movements where variant_id = ${variant.id}
    `;
    expect(balance.balance).toBe(2);
  });

  it('lists movements and filters them by variant and type', async () => {
    const variant = await seedVariant({ stock: 1 });
    const other = await seedVariant();

    await postMovement({ variantId: variant.id, quantity: 1, reason: 'Restock' });
    await postMovement({ variantId: other.id, quantity: 2, reason: 'Restock' });

    const all = await app.request('/api/admin/stock-movements', {
      headers: { Authorization: authHeader },
    });
    expect(all.status).toBe(200);
    const allBody = (await all.json()) as { movements: unknown[] };
    expect(allBody.movements.length).toBe(3);

    const byVariant = await app.request(`/api/admin/stock-movements?variantId=${variant.id}`, {
      headers: { Authorization: authHeader },
    });
    const variantBody = (await byVariant.json()) as { movements: unknown[] };
    // The seeded production movement plus the adjustment above.
    expect(variantBody.movements.length).toBe(2);

    const byType = await app.request('/api/admin/stock-movements?type=adjustment', {
      headers: { Authorization: authHeader },
    });
    const typeBody = (await byType.json()) as { movements: unknown[] };
    expect(typeBody.movements.length).toBe(2);

    const badFilter = await app.request('/api/admin/stock-movements?type=bogus', {
      headers: { Authorization: authHeader },
    });
    expect(badFilter.status).toBe(400);
  });

  it('reports the stock level per variant for the admin view', async () => {
    const variant = await seedVariant({ stock: 4 });
    const empty = await seedVariant();

    const response = await app.request('/api/admin/stock-movements/stock-levels', {
      headers: { Authorization: authHeader },
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      stockLevels: Array<{ variantId: string; stock: number }>;
    };
    const levels = new Map(body.stockLevels.map((l) => [l.variantId, l.stock]));
    expect(levels.get(variant.id)).toBe(4);
    expect(levels.get(empty.id)).toBe(0);
  });

  it('rejects a malformed stock level request', async () => {
    const response = await app.request('/api/admin/stock-movements/stock-level/not-a-uuid', {
      headers: { Authorization: authHeader },
    });
    expect(response.status).toBe(400);
  });
});
