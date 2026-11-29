// Shared helpers for the API integration tests that run against a real
// Postgres. The unit suites mock @lotr/db, so the raw SQL (advisory locks,
// FOR UPDATE reads, unique references) has no other coverage.
//
// The pool binds DATABASE_URL at import time, so the assignment and the
// imports must both stay at the top of this module in this exact order.
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/lotr_test';

import { readdirSync, readFileSync } from 'node:fs';

const { client } = await import('@lotr/db');
const { default: app } = await import('../index');
const { signAdminToken } = await import('../lib/auth-token');

export { app, client };

/** Bearer token for the admin routes, signed with the test secret. */
export function adminToken(): string {
  return signAdminToken('admin');
}

export const TABLES = [
  'notification_attempts',
  'order_lines',
  'stock_movements',
  'orders',
  'variant_attributes',
  'soap_variants',
  'catalog_attributes',
  'commerce_settings',
];

export const reachable = await client`
  select 1 as ok
`
  .then(() => true)
  .catch(() => false);

const migrationsDir = new URL('../../../db/drizzle/', import.meta.url);

export async function applyMigrations(): Promise<void> {
  const [row] = await client`select to_regclass('public.orders') is not null as has_orders`;
  if (row?.has_orders) return;
  for (const file of readdirSync(migrationsDir).sort()) {
    if (!file.endsWith('.sql')) continue;
    const raw = readFileSync(new URL(file, migrationsDir), 'utf-8');
    for (const statement of raw.split('--> statement-breakpoint')) {
      const trimmed = statement.trim();
      if (trimmed.length > 0) await client.unsafe(trimmed);
    }
  }
}

export async function resetTables(): Promise<void> {
  await client.unsafe(`truncate ${TABLES.join(', ')} cascade`);
}

export interface SeededVariant {
  id: string;
}

export async function seedVariant(
  opts: { unitPrice?: string; enabled?: boolean; archived?: boolean; stock?: number } = {},
): Promise<SeededVariant> {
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
  return { id: variant.id };
}
