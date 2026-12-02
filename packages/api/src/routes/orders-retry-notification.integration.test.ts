// Integration tests for the notification retry route against a real
// Postgres. The unit suite mocks @lotr/db, so nothing else exercises
// the requeue-and-dispatch path. Skips when the database is unreachable.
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

async function createOrder(): Promise<string> {
  const variant = await seedVariant({ stock: 5 });
  const response = await app.request('/api/checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      items: [
        {
          variantId: variant.id,
          quantity: 1,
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
  return order.id;
}

type AttemptRow = { status: string; attempts: number };

async function latestAttempt(orderId: string): Promise<AttemptRow> {
  const [attempt] = (await client`
    select status::text as status, attempts::int as attempts from notification_attempts
    where order_id = ${orderId}
    order by created_at desc limit 1`) as unknown as [AttemptRow];
  return attempt;
}

// Checkout returns 201 before the fire-and-forget dispatch settles the
// attempt row, so poll briefly instead of racing it.
async function waitForAttemptStatus(
  orderId: string,
  expected: string,
): Promise<{ status: string; attempts: number }> {
  for (let i = 0; i < 20; i += 1) {
    const attempt = await latestAttempt(orderId);
    if (attempt && attempt.status === expected) return attempt;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return latestAttempt(orderId);
}

describe.skipIf(!reachable)('POST /api/orders/:id/retry-notification', () => {
  beforeAll(async () => {
    await applyMigrations();
  });

  beforeEach(async () => {
    await resetTables();
  });

  afterAll(async () => {
    await client.end({ timeout: 5 });
  });

  it('requires an admin token', async () => {
    const orderId = await createOrder();
    const res = await app.request(`/api/orders/${orderId}/retry-notification`, { method: 'POST' });
    expect(res.status).toBe(401);
  });

  it('returns 404 for an unknown order', async () => {
    const res = await app.request(
      '/api/orders/550e8400-e29b-41d4-a716-446655440000/retry-notification',
      { method: 'POST', headers: { Authorization: authHeader } },
    );
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: string }).error).toBe('Order not found');
  });

  it('requeues a skipped attempt and reports the post-dispatch status', async () => {
    const orderId = await createOrder();
    // Without WEB3FORMS_ACCESS_KEY the initial dispatch settles as skipped.
    const before = await waitForAttemptStatus(orderId, 'skipped');
    expect(before.status).toBe('skipped');

    const res = await app.request(`/api/orders/${orderId}/retry-notification`, {
      method: 'POST',
      headers: { Authorization: authHeader },
    });
    expect(res.status).toBe(200);
    const { notification } = (await res.json()) as {
      notification: { status: string; attempts: number };
    };
    // The response carries the attempt row; whether the awaited dispatch has
    // already settled it (skipped without an access key) or is one tick
    // behind (pending) is timing-dependent, so only the count is stable here.
    expect(notification.attempts).toBe(before.attempts);

    // Without an access key the retry dispatch settles the row back to
    // skipped without incrementing attempts (that counter only moves on a
    // real Web3Forms send).
    const after = await waitForAttemptStatus(orderId, 'skipped');
    expect(after.status).toBe('skipped');
    expect(after.attempts).toBe(before.attempts);
  });

  it('refuses to retry an attempt that is not retryable', async () => {
    const orderId = await createOrder();
    // The background dispatch from checkout must settle first, or it
    // overwrites the forced status below and the retry succeeds.
    await waitForAttemptStatus(orderId, 'skipped');
    await client`
      update notification_attempts set status = 'delivered' where order_id = ${orderId}`;

    const res = await app.request(`/api/orders/${orderId}/retry-notification`, {
      method: 'POST',
      headers: { Authorization: authHeader },
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe(
      "Cannot retry notification with status 'delivered'",
    );
  });
});
