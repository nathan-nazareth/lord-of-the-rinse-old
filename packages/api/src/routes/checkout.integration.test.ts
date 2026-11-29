// Integration tests for POST /api/checkout against a real Postgres.
// The unit suite (checkout.test.ts) mocks @lotr/db, so the raw SQL has no
// coverage anywhere else: advisory locks, FOR UPDATE reads, the unique
// order-reference generation and the stock-allocation arithmetic.
// Skips automatically when the database from .env.example is unreachable.
// The pool binds DATABASE_URL at import time, so the assignment and the
// imports must both stay at the top in this exact order.
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/lotr_test';

import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const { client } = await import('@lotr/db');
const { default: app } = await import('../index');

let reachable = true;
try {
  await client`select 1`;
} catch {
  reachable = false;
}

const TABLES = [
  'notification_attempts',
  'order_lines',
  'stock_movements',
  'orders',
  'variant_attributes',
  'soap_variants',
  'catalog_attributes',
  'commerce_settings',
];

const migrationsDir = new URL('../../../db/drizzle/', import.meta.url);

async function applyMigrations() {
  const [row] = await client`select to_regclass('public.orders') is not null as has_orders`;
  if (row?.has_orders) return;
  for (const file of readdirSync(migrationsDir).sort()) {
    if (!file.endsWith('.sql')) continue;
    const raw = readFileSync(new URL(file, migrationsDir), 'utf-8');
    for (const stmt of raw.split('--> statement-breakpoint')) {
      const trimmed = stmt.trim();
      if (trimmed.length > 0) await client.unsafe(trimmed);
    }
  }
}

async function seedVariant(
  opts: { unitPrice?: string; enabled?: boolean; archived?: boolean; stock?: number } = {},
): Promise<string> {
  const { unitPrice = '12.50', enabled = true, archived = false, stock = 0 } = opts;
  const slug = `test-variant-${crypto.randomUUID()}`;
  const [variant] = await client`
    insert into soap_variants (name, slug, unit_price, enabled, archived)
    values ('Test Variant', ${slug}, ${unitPrice}, ${enabled}, ${archived})
    returning id
  `;
  if (stock > 0) {
    await client`
      insert into stock_movements (variant_id, type, quantity, reason)
      values (${variant.id}, 'production', ${stock}, 'integration-test seed')
    `;
  }
  return variant.id;
}

function postCheckout(items: Array<{ variantId: string; quantity: number }>) {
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
    }),
  });
}

describe.skipIf(!reachable)('POST /api/checkout (integration)', () => {
  beforeAll(async () => {
    await applyMigrations();
  });

  beforeEach(async () => {
    await client.unsafe(`truncate ${TABLES.join(', ')} cascade`);
  });

  afterAll(async () => {
    await client.end({ timeout: 5 });
    client.end({ timeout: 5 }).catch(() => {});
  });

  it('creates an order with a unique reference, order lines and a stock allocation', async () => {
    const variantId = await seedVariant({ unitPrice: '12.50', stock: 5 });

    const response = await postCheckout([{ variantId, quantity: 2 }]);
    expect(response.status).toBe(201);
    const body = (await response.json()) as { reference: string; status: string };
    expect(body.status).toBe('new');
    expect(body.reference).toMatch(/^LOR-\d{8}-\d{4}$/);

    const [order] = await client`
      select id, status, total, customer_name from orders where reference = ${body.reference}
    `;
    expect(order.status).toBe('new');
    expect(order.customer_name).toBe('Test Customer');
    // 2 × 12.50 = 25.00, no discount tiers configured.
    expect(order.total).toBe('25.00');

    const [line] = await client`
      select quantity, unit_price, allocated_from_stock, quantity_to_produce
      from order_lines where order_id = ${order.id}
    `;
    expect(line.quantity).toBe(2);
    expect(line.allocated_from_stock).toBe(2);
    expect(line.quantity_to_produce).toBe(0);

    const [movement] = await client`
      select quantity, type from stock_movements where variant_id = ${variantId} and type = 'allocation'
    `;
    expect(movement.quantity).toBe(-2);
  });

  it('allocates from stock only up to the available balance and marks the rest for production', async () => {
    const variantId = await seedVariant({ stock: 3 });

    const response = await postCheckout([{ variantId, quantity: 10 }]);
    expect(response.status).toBe(201);

    const [line] = await client`
      select allocated_from_stock, quantity_to_produce
      from order_lines join orders on orders.id = order_lines.order_id
      where variant_id = ${variantId}
    `;
    expect(line.allocated_from_stock).toBe(3);
    expect(line.quantity_to_produce).toBe(7);
  });

  it('rejects disabled and archived variants', async () => {
    const disabled = await seedVariant({ enabled: false });
    const archived = await seedVariant({ archived: true });

    const resDisabled = await postCheckout([{ variantId: disabled, quantity: 1 }]);
    expect(resDisabled.status).toBe(400);

    const resArchived = await postCheckout([{ variantId: archived, quantity: 1 }]);
    expect(resArchived.status).toBe(400);

    const [count] = await client`select count(*)::int as n from orders`;
    expect(count.n).toBe(0);
  });

  it('hands out unique references under concurrent checkouts', async () => {
    const variantId = await seedVariant({ stock: 4 });

    // 8 concurrent checkouts of the same variant: the per-date advisory
    // lock must serialize reference generation so every order gets its
    // own sequence number.
    const responses = await Promise.all(
      Array.from({ length: 8 }, () => postCheckout([{ variantId, quantity: 1 }])),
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
    const variantId = await seedVariant({ stock: 3 });

    const responses = await Promise.all(
      Array.from({ length: 6 }, () => postCheckout([{ variantId, quantity: 2 }])),
    );
    for (const response of responses) {
      expect(response.status).toBe(201);
    }

    // Every line wants 2 units but only 3 exist: the per-variant advisory
    // lock must serialize the read-then-allocate so the ledger never
    // goes negative.
    const [allocation] = await client`
      select coalesce(sum(quantity), 0)::int as allocated
      from stock_movements where variant_id = ${variantId} and type = 'allocation'
    `;
    expect(allocation.allocated).toBeGreaterThanOrEqual(-3);
    const [balance] = await client`
      select coalesce(sum(quantity), 0)::int as balance
      from stock_movements where variant_id = ${variantId}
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
    const variantId = await seedVariant({ unitPrice: '10.00' });
    await client`
      insert into commerce_settings (key, value)
      values ('discount_tiers', ${JSON.stringify([{ minItems: 3, percent: 10 }])})
    `;

    const response = await postCheckout([{ variantId, quantity: 3 }]);
    expect(response.status).toBe(201);

    const [order] = await client`select total from orders limit 1`;
    // 3 × 10.00 = 30.00, 10% off = 27.00.
    expect(order.total).toBe('27.00');
  });

  it('records a pending notification attempt for every order', async () => {
    const variantId = await seedVariant();

    await postCheckout([{ variantId, quantity: 1 }]);

    const [attempt] = await client`
      select provider, status, attempts from notification_attempts limit 1
    `;
    expect(attempt.provider).toBe('web3forms');
    expect(attempt.status).toBe('pending');
    expect(attempt.attempts).toBe(0);
  });
});
