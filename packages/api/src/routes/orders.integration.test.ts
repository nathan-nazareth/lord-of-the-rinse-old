// Integration tests for the admin order routes against a real Postgres.
// The unit suite mocks @lotr/db, so the row locking, the status
// re-validation and the cancellation restock have no coverage anywhere
// else. Skips automatically when the test database is unreachable.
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

async function createOrder(
  variantId: string,
  quantity = 2,
): Promise<{ id: string; reference: string }> {
  const variant = await seedVariant({ stock: 5 });
  const response = await app.request('/api/checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      items: [
        {
          variantId: variant.id,
          quantity,
          displayName: 'Test Variant',
          unitPrice: '12.50',
        },
      ],
      customerName: 'Test Customer',
      customerEmail: 'test@example.com',
    }),
  });
  expect(response.status).toBe(201);
  const body = (await response.json()) as { reference: string };
  const [order] = await client`select id from orders where reference = ${body.reference}`;
  return { id: order.id, reference: body.reference };
}

function patchStatus(id: string, status: string) {
  return app.request(`/api/orders/${id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: authHeader },
    body: JSON.stringify({ status }),
  });
}

describe.skipIf(!reachable)('admin order routes (integration)', () => {
  beforeAll(async () => {
    await applyMigrations();
  });

  beforeEach(async () => {
    await resetTables();
  });

  afterAll(async () => {
    await client.end({ timeout: 5 });
  });

  it('requires an admin token for the order routes', async () => {
    const order = await createOrder(crypto.randomUUID());

    const anonymous = await app.request('/api/orders');
    expect(anonymous.status).toBe(401);

    const bogus = await app.request('/api/orders', {
      headers: { Authorization: 'Bearer not-a-token' },
    });
    expect(bogus.status).toBe(401);

    const authorized = await app.request('/api/orders', {
      headers: { Authorization: authHeader },
    });
    expect(authorized.status).toBe(200);
    expect(order.id).toBeTruthy();
  });

  it('lists orders and filters them by status', async () => {
    const order = await createOrder(crypto.randomUUID());

    const all = await app.request('/api/orders', { headers: { Authorization: authHeader } });
    expect(all.status).toBe(200);
    const allBody = (await all.json()) as { orders: Array<{ id: string }> };
    expect(allBody.orders).toHaveLength(1);

    const newOnly = await app.request('/api/orders?status=new', {
      headers: { Authorization: authHeader },
    });
    expect(newOnly.status).toBe(200);
    const newBody = (await newOnly.json()) as { orders: Array<{ id: string }> };
    expect(newBody.orders).toHaveLength(1);

    const fulfilledOnly = await app.request('/api/orders?status=fulfilled', {
      headers: { Authorization: authHeader },
    });
    const fulfilledBody = (await fulfilledOnly.json()) as { orders: unknown[] };
    expect(fulfilledBody.orders).toHaveLength(0);

    const badFilter = await app.request('/api/orders?status=nonsense', {
      headers: { Authorization: authHeader },
    });
    expect(badFilter.status).toBe(400);
    expect(order.id).toBeTruthy();
  });

  it('returns the order with its lines', async () => {
    const order = await createOrder(crypto.randomUUID(), 3);

    const response = await app.request(`/api/orders/${order.id}`, {
      headers: { Authorization: authHeader },
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      order: { reference: string; total: string };
      lines: Array<{ quantity: number; allocatedFromStock: number }>;
    };
    expect(body.order.reference).toBe(order.reference);
    // 3 × 12.50 = 37.50, minus the platform default 10% tier for 3 items.
    expect(body.order.total).toBe('33.75');
    expect(body.lines).toHaveLength(1);
    expect(body.lines[0].quantity).toBe(3);
    expect(body.lines[0].allocatedFromStock).toBe(3);
  });

  it('rejects malformed ids and unknown orders', async () => {
    const badId = await app.request('/api/orders/not-a-uuid', {
      headers: { Authorization: authHeader },
    });
    expect(badId.status).toBe(400);

    const missing = await app.request(`/api/orders/${crypto.randomUUID()}`, {
      headers: { Authorization: authHeader },
    });
    expect(missing.status).toBe(404);
  });

  it('walks the valid status transitions', async () => {
    const order = await createOrder(crypto.randomUUID());

    const processing = await patchStatus(order.id, 'processing');
    expect(processing.status).toBe(200);
    const [afterProcessing] = await client`select status from orders where id = ${order.id}`;
    expect(afterProcessing.status).toBe('processing');

    const fulfilled = await patchStatus(order.id, 'fulfilled');
    expect(fulfilled.status).toBe(200);
    const [afterFulfilled] = await client`select status from orders where id = ${order.id}`;
    expect(afterFulfilled.status).toBe('fulfilled');
  });

  it('refuses transitions the state machine does not allow', async () => {
    const order = await createOrder(crypto.randomUUID());

    const skipped = await patchStatus(order.id, 'fulfilled');
    expect(skipped.status).toBe(400);

    const unknownStatus = await patchStatus(order.id, 'shipped');
    expect(unknownStatus.status).toBe(400);

    const [row] = await client`select status from orders where id = ${order.id}`;
    expect(row.status).toBe('new');
  });

  it('restocks the allocated units when an order is cancelled', async () => {
    const variant = await seedVariant({ stock: 5 });
    const response = await app.request('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [
          {
            variantId: variant.id,
            quantity: 3,
            displayName: 'Test Variant',
            unitPrice: '12.50',
          },
        ],
        customerName: 'Test Customer',
        customerEmail: 'test@example.com',
      }),
    });
    const body = (await response.json()) as { reference: string };
    const [order] = await client`select id from orders where reference = ${body.reference}`;

    const [balanceBefore] = await client`
      select coalesce(sum(quantity), 0)::int as balance
      from stock_movements where variant_id = ${variant.id}
    `;
    expect(balanceBefore.balance).toBe(2);

    const cancelled = await patchStatus(order.id, 'cancelled');
    expect(cancelled.status).toBe(200);

    const [restock] = await client`
      select quantity, type from stock_movements
      where variant_id = ${variant.id} and type = 'cancellation_restock'
    `;
    expect(restock.quantity).toBe(3);

    const [balanceAfter] = await client`
      select coalesce(sum(quantity), 0)::int as balance
      from stock_movements where variant_id = ${variant.id}
    `;
    expect(balanceAfter.balance).toBe(5);
  });

  it('serializes concurrent status updates to the same order', async () => {
    const order = await createOrder(crypto.randomUUID());

    // Both requests target 'processing'. The row lock makes the second one
    // observe the first one's committed status, so the second update has to
    // fail the state machine instead of silently overwriting the row.
    const [first, second] = await Promise.all([
      patchStatus(order.id, 'processing'),
      patchStatus(order.id, 'processing'),
    ]);
    expect([first.status, second.status].sort()).toEqual([200, 400]);

    const [row] = await client`select status from orders where id = ${order.id}`;
    expect(row.status).toBe('processing');
  });

  it('refuses a transition out of a terminal status', async () => {
    const order = await createOrder(crypto.randomUUID());

    expect((await patchStatus(order.id, 'cancelled')).status).toBe(200);

    // 'cancelled' is terminal: nothing may follow it.
    const afterCancel = await patchStatus(order.id, 'processing');
    expect(afterCancel.status).toBe(400);
  });
});
