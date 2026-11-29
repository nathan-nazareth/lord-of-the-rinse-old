import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  adminToken,
  app,
  applyMigrations,
  client,
  reachable,
  resetTables,
  seedVariant,
} from '../test-utils/test-server';

interface QueueEntry {
  variantId: string | null;
  displayName: string;
  totalToProduce: number;
  orders: Array<{ reference: string; quantity: number }>;
}

async function seedOrder(
  reference: string,
  status: string,
  lines: Array<{ variantId: string | null; displayName: string; quantityToProduce: number }>,
): Promise<void> {
  const [order] = await client`
    insert into orders (reference, status, customer_name, customer_email, total)
    values (${reference}, ${status}, 'Test Buyer', 'buyer@example.com', '100.00')
    returning id
  `;
  for (const line of lines) {
    await client`
      insert into order_lines (
        order_id, variant_id, display_name, quantity, unit_price, allocated_from_stock, quantity_to_produce
      )
      values (
        ${order.id}, ${line.variantId}, ${line.displayName}, 1, '100.00', 0, ${line.quantityToProduce}
      )
    `;
  }
}

describe.skipIf(!reachable)('Production queue - admin API', () => {
  const auth = () => ({ Authorization: `Bearer ${adminToken()}` });

  const queue = async (): Promise<QueueEntry[]> => {
    const res = await app.request('/api/admin/production-queue', { headers: auth() });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { queue: QueueEntry[] };
    return body.queue;
  };

  beforeAll(async () => {
    await applyMigrations();
  });

  beforeEach(async () => {
    await resetTables();
  });

  it('requires an admin token', async () => {
    const res = await app.request('/api/admin/production-queue');

    expect(res.status).toBe(401);
  });

  it('is empty when nothing has to be produced', async () => {
    expect(await queue()).toEqual([]);
  });

  it('sums the quantities of the same variant across orders', async () => {
    const { id: variantId } = await seedVariant();

    await seedOrder('LOR-1', 'new', [
      { variantId, displayName: 'Lavender', quantityToProduce: 3 },
    ]);
    await seedOrder('LOR-2', 'processing', [
      { variantId, displayName: 'Lavender', quantityToProduce: 4 },
    ]);

    const entries = await queue();
    expect(entries).toHaveLength(1);
    expect(entries[0].variantId).toBe(variantId);
    expect(entries[0].displayName).toBe('Lavender');
    expect(entries[0].totalToProduce).toBe(7);
    expect(entries[0].orders).toEqual([
      { reference: 'LOR-1', quantity: 3 },
      { reference: 'LOR-2', quantity: 4 },
    ]);
  });

  it('ignores lines that need no production', async () => {
    const { id: variantId } = await seedVariant();

    await seedOrder('LOR-1', 'new', [
      { variantId, displayName: 'Lavender', quantityToProduce: 0 },
    ]);

    expect(await queue()).toEqual([]);
  });

  it('ignores orders that are no longer active', async () => {
    const { id: variantId } = await seedVariant();

    await seedOrder('LOR-1', 'cancelled', [
      { variantId, displayName: 'Lavender', quantityToProduce: 5 },
    ]);
    await seedOrder('LOR-2', 'shipped', [
      { variantId, displayName: 'Lavender', quantityToProduce: 5 },
    ]);

    expect(await queue()).toEqual([]);
  });

  it('groups lines without a variant by their display name', async () => {
    await seedOrder('LOR-1', 'new', [
      { variantId: null, displayName: 'Custom Soap', quantityToProduce: 2 },
    ]);
    await seedOrder('LOR-2', 'new', [
      { variantId: null, displayName: 'Custom Soap', quantityToProduce: 3 },
    ]);
    await seedOrder('LOR-3', 'new', [
      { variantId: null, displayName: 'Other Soap', quantityToProduce: 1 },
    ]);

    const entries = await queue();
    expect(entries).toHaveLength(2);
    const custom = entries.find((entry) => entry.displayName === 'Custom Soap');
    expect(custom?.variantId).toBeNull();
    expect(custom?.totalToProduce).toBe(5);
    expect(custom?.orders).toHaveLength(2);
  });
});
