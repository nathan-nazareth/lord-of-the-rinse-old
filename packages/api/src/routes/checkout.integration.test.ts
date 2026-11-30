// Integration tests for POST /api/checkout against a real Postgres.
// The unit suite (checkout.test.ts) mocks @lotr/db, so the raw SQL has no
// coverage anywhere else: advisory locks, FOR UPDATE reads, the unique
// order-reference generation and the stock-allocation arithmetic.
// Skips automatically when the test database is unreachable.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  app,
  applyMigrations,
  client,
  reachable,
  resetTables,
  seedVariant,
} from '../test-utils/test-server';

function postCheckout(
  items: Array<{ variantId: string; quantity: number }>,
  quotedTotal?: string,
) {
  return app.request('/api/checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      items: items.map((item) => ({
        variantId: item.variantId,
        quantity: item.quantity,
        displayName: 'Test Variant',
        unitPrice: '12.50',
      })),
      customerName: 'Test Customer',
      customerEmail: 'test@example.com',
      ...(quotedTotal !== undefined ? { quotedTotal } : {}),
    }),
  });
}

/**
 * Quote a total the way the storefront does: read the tiers the catalog
 * publishes, then apply the highest tier the cart qualifies for.
 */
async function quoteFromCatalog(quantity: number, unitPriceCents: number): Promise<string> {
  const response = await app.request('/api/catalog');
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    settings: { discount_tiers?: Array<{ minItems: number; percent: number }> };
  };

  const tiers = body.settings.discount_tiers ?? [];
  const tier = [...tiers]
    .sort((a, b) => b.minItems - a.minItems)
    .find((candidate) => quantity >= candidate.minItems);

  const subtotalCents = quantity * unitPriceCents;
  const discountCents = Math.round((subtotalCents * (tier?.percent ?? 0)) / 100);
  return ((subtotalCents - discountCents) / 100).toFixed(2);
}

describe.skipIf(!reachable)('POST /api/checkout (integration)', () => {
  beforeAll(async () => {
    await applyMigrations();
  });

  beforeEach(async () => {
    await resetTables();
  });

  afterAll(async () => {
    await client.end({ timeout: 5 });
  });

  it('creates an order with a unique reference, order lines and a stock allocation', async () => {
    const variant = await seedVariant({ unitPrice: '12.50', stock: 5 });

    const response = await postCheckout([{ variantId: variant.id, quantity: 2 }]);
    expect(response.status).toBe(201);
    const body = (await response.json()) as { reference: string; status: string };
    expect(body.status).toBe('new');
    expect(body.reference).toMatch(/^LOR-\d{8}-\d{4}$/);

    const [order] = await client`
      select id, status, total, customer_name from orders where reference = ${body.reference}
    `;
    expect(order.status).toBe('new');
    expect(order.customer_name).toBe('Test Customer');
    // 2 × 12.50 = 25.00, minus the platform default 10% tier for 2 items.
    expect(order.total).toBe('22.50');

    const [line] = await client`
      select quantity, unit_price, allocated_from_stock, quantity_to_produce
      from order_lines where order_id = ${order.id}
    `;
    expect(line.quantity).toBe(2);
    expect(line.allocated_from_stock).toBe(2);
    expect(line.quantity_to_produce).toBe(0);

    const [movement] = await client`
      select quantity, type from stock_movements where variant_id = ${variant.id} and type = 'allocation'
    `;
    expect(movement.quantity).toBe(-2);
  });

  it('allocates from stock only up to the available balance and marks the rest for production', async () => {
    const variant = await seedVariant({ stock: 3 });

    const response = await postCheckout([{ variantId: variant.id, quantity: 10 }]);
    expect(response.status).toBe(201);

    const [line] = await client`
      select allocated_from_stock, quantity_to_produce
      from order_lines join orders on orders.id = order_lines.order_id
      where variant_id = ${variant.id}
    `;
    expect(line.allocated_from_stock).toBe(3);
    expect(line.quantity_to_produce).toBe(7);
  });

  it('rejects disabled and archived variants', async () => {
    const disabled = await seedVariant({ enabled: false });
    const archived = await seedVariant({ archived: true });

    const resDisabled = await postCheckout([{ variantId: disabled.id, quantity: 1 }]);
    expect(resDisabled.status).toBe(400);

    const resArchived = await postCheckout([{ variantId: archived.id, quantity: 1 }]);
    expect(resArchived.status).toBe(400);

    const [count] = await client`select count(*)::int as n from orders`;
    expect(count.n).toBe(0);
  });

  it('hands out unique references under concurrent checkouts', async () => {
    const variant = await seedVariant({ stock: 4 });

    // 8 concurrent checkouts of the same variant: the per-date advisory
    // lock must serialize reference generation so every order gets its
    // own sequence number.
    const responses = await Promise.all(
      Array.from({ length: 8 }, () => postCheckout([{ variantId: variant.id, quantity: 1 }])),
    );
    for (const response of responses) {
      expect(response.status).toBe(201);
    }
    const bodies = await Promise.all(responses.map((r) => r.json()));
    const references = bodies.map((b) => (b as { reference: string }).reference);
    expect(new Set(references).size).toBe(8);

    const [count] = await client`select count(*)::int as n from orders`;
    expect(count.n).toBe(8);
  });

  it('never allocates more than the available stock across concurrent checkouts', async () => {
    const variant = await seedVariant({ stock: 3 });

    const responses = await Promise.all(
      Array.from({ length: 6 }, () => postCheckout([{ variantId: variant.id, quantity: 2 }])),
    );
    for (const response of responses) {
      expect(response.status).toBe(201);
    }

    // Every line wants 2 units but only 3 exist: the per-variant advisory
    // lock must serialize the read-then-allocate so the ledger never
    // goes negative.
    const [allocation] = await client`
      select coalesce(sum(quantity), 0)::int as allocated
      from stock_movements where variant_id = ${variant.id} and type = 'allocation'
    `;
    expect(allocation.allocated).toBeGreaterThanOrEqual(-3);
    const [balance] = await client`
      select coalesce(sum(quantity), 0)::int as balance
      from stock_movements where variant_id = ${variant.id}
    `;
    expect(balance.balance).toBeGreaterThanOrEqual(0);

    const [lines] = await client`
      select coalesce(sum(allocated_from_stock), 0)::int as allocated,
             coalesce(sum(quantity_to_produce), 0)::int as to_produce
      from order_lines
    `;
    expect(lines.allocated).toBeLessThanOrEqual(3);
    expect(lines.allocated + lines.to_produce).toBe(12);
  });

  it('applies admin-configured discount tiers to the order total', async () => {
    const variant = await seedVariant({ unitPrice: '10.00' });
    await client`
      insert into commerce_settings (key, value)
      values ('discount_tiers', ${JSON.stringify([{ minItems: 3, percent: 10 }])})
    `;

    const response = await postCheckout([{ variantId: variant.id, quantity: 3 }]);
    expect(response.status).toBe(201);

    const [order] = await client`select total from orders limit 1`;
    // 3 × 10.00 = 30.00, 10% off = 27.00.
    expect(order.total).toBe('27.00');
  });

  it('charges exactly what the catalog quotes, with the platform default tiers', async () => {
    const variant = await seedVariant({ unitPrice: '12.50', stock: 5 });

    const expected = await quoteFromCatalog(3, 1250);
    expect(expected).toBe('33.75');

    const response = await postCheckout([{ variantId: variant.id, quantity: 3 }]);
    expect(response.status).toBe(201);

    const [order] = await client`select total from orders limit 1`;
    expect(order.total).toBe(expected);
  });

  it('charges exactly what the catalog quotes, with admin-configured tiers', async () => {
    const variant = await seedVariant({ unitPrice: '12.50', stock: 5 });
    await client`
      insert into commerce_settings (key, value)
      values ('discount_tiers', ${JSON.stringify([{ minItems: 3, percent: 20 }])})
    `;

    const expected = await quoteFromCatalog(3, 1250);
    expect(expected).toBe('30.00');

    const response = await postCheckout([{ variantId: variant.id, quantity: 3 }]);
    expect(response.status).toBe(201);

    const [order] = await client`select total from orders limit 1`;
    expect(order.total).toBe(expected);
  });

  it('rejects checkout with 409 when the quoted total no longer matches, creating no order', async () => {
    const variant = await seedVariant({ unitPrice: '12.50', stock: 5 });

    // A storefront that quoted the full subtotal (stale catalog cache, or a
    // price edit between its quote and this checkout) must never be charged
    // the server's recomputed total silently.
    const response = await postCheckout([{ variantId: variant.id, quantity: 2 }], '25.00');
    expect(response.status).toBe(409);
    const body = (await response.json()) as { error: string; total: string };
    expect(body.total).toBe('22.50');
    expect(body.error).toContain('price has changed');

    const [count] = await client`select count(*)::int as n from orders`;
    expect(count.n).toBe(0);
    const [movements] = await client`
      select count(*)::int as n from stock_movements where type = 'allocation'
    `;
    expect(movements.n).toBe(0);
  });

  it('accepts checkout when the quoted total matches the charged total', async () => {
    const variant = await seedVariant({ unitPrice: '12.50', stock: 5 });

    const quoted = await quoteFromCatalog(2, 1250);
    expect(quoted).toBe('22.50');

    const response = await postCheckout([{ variantId: variant.id, quantity: 2 }], quoted);
    expect(response.status).toBe(201);
    const body = (await response.json()) as { reference: string };
    expect(body.reference).toMatch(/^LOR-\d{8}-\d{4}$/);
  });

  it('records a pending notification attempt for every order', async () => {
    const variant = await seedVariant();

    await postCheckout([{ variantId: variant.id, quantity: 1 }]);

    const [attempt] = await client`
      select provider, status, attempts from notification_attempts limit 1
    `;
    expect(attempt.provider).toBe('web3forms');
    expect(attempt.status).toBe('pending');
    expect(attempt.attempts).toBe(0);
  });
});
