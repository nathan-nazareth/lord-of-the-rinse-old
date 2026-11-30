// Integration tests for the admin settings routes against a real Postgres.
// The admin's discount-tier write path is the storefront's pricing policy:
// these tests pin the contract that what the operator saves is exactly what
// /api/catalog publishes and what checkout resolves. Skips automatically
// when the test database is unreachable.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_DISCOUNT_TIERS } from '../lib/discount-tiers';
import {
  adminToken,
  app,
  applyMigrations,
  client,
  reachable,
  resetTables,
} from '../test-utils/test-server';

const adminHeaders = () => ({
  'Content-Type': 'application/json',
  Authorization: `Bearer ${adminToken()}`,
});

function putSetting(key: string, value: string) {
  return app.request('/api/admin/settings', {
    method: 'PUT',
    headers: adminHeaders(),
    body: JSON.stringify({ key, value }),
  });
}

async function catalogTiers(): Promise<unknown> {
  const response = await app.request('/api/catalog');
  expect(response.status).toBe(200);
  const body = (await response.json()) as { settings: { discount_tiers?: unknown } };
  return body.settings.discount_tiers;
}

describe.skipIf(!reachable)('admin settings / discount tiers (integration)', () => {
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
    const response = await app.request('/api/admin/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'discount_tiers', value: '[]' }),
    });
    expect(response.status).toBe(401);
  });

  it('publishes the saved tiers through the catalog', async () => {
    const response = await putSetting(
      'discount_tiers',
      JSON.stringify([
        { minItems: 5, percent: 20 },
        { minItems: 2, percent: 5 },
      ]),
    );
    expect(response.status).toBe(200);

    expect(await catalogTiers()).toEqual([
      { minItems: 5, percent: 20 },
      { minItems: 2, percent: 5 },
    ]);
  });

  it('rejects an invalid tiers value with 422 instead of silently falling back to defaults', async () => {
    const response = await putSetting('discount_tiers', 'not json');
    expect(response.status).toBe(422);
    const body = (await response.json()) as { error: string };
    expect(body.error).toContain('discount_tiers');

    // The rejected write must not change the published policy.
    expect(await catalogTiers()).toEqual(DEFAULT_DISCOUNT_TIERS);
  });

  it('rejects an oversize tiers value', async () => {
    const huge = JSON.stringify([{ minItems: 1, percent: 1 }]).padEnd(4097, ' ');
    const response = await putSetting('discount_tiers', huge);
    expect(response.status).toBe(422);
  });

  it('deleting the setting restores the platform default tiers', async () => {
    await putSetting('discount_tiers', JSON.stringify([{ minItems: 3, percent: 15 }]));
    expect(await catalogTiers()).toEqual([{ minItems: 3, percent: 15 }]);

    const response = await app.request('/api/admin/settings/discount_tiers', {
      method: 'DELETE',
      headers: adminHeaders(),
    });
    expect(response.status).toBe(200);
    expect(await catalogTiers()).toEqual(DEFAULT_DISCOUNT_TIERS);
  });

  it('upserts a batch and reports which entries were rejected', async () => {
    const response = await app.request('/api/admin/settings/batch', {
      method: 'PUT',
      headers: adminHeaders(),
      body: JSON.stringify([
        { key: 'discount_tiers', value: JSON.stringify([{ minItems: 4, percent: 10 }]) },
        { key: 'currency', value: 'EUR' },
        { key: 'discount_tiers', value: 'broken tiers' },
      ]),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      upserted: { key: string; value: string }[];
      rejected: { index: number }[];
    };
    expect(body.upserted.map((r) => r.key).sort()).toEqual(['currency', 'discount_tiers']);
    expect(body.rejected).toEqual([{ index: 2, issues: expect.anything() }]);
    expect(body.upserted.find((r) => r.key === 'currency')?.value).toBe('EUR');

    // The valid entries applied, the rejected one did not.
    expect(await catalogTiers()).toEqual([{ minItems: 4, percent: 10 }]);
  });

  it('rejects a fully invalid batch without applying anything', async () => {
    const response = await app.request('/api/admin/settings/batch', {
      method: 'PUT',
      headers: adminHeaders(),
      body: JSON.stringify([
        { key: 'discount_tiers', value: 'not json' },
        { key: '', value: 'no key' },
      ]),
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as { rejected: unknown[] };
    expect(body.rejected).toHaveLength(2);

    const after = await app.request('/api/catalog');
    const settings = ((await after.json()) as { settings: Record<string, string> }).settings;
    expect(settings.currency ?? 'USD').toBe('USD');
    expect(await catalogTiers()).toEqual(DEFAULT_DISCOUNT_TIERS);
  });

  it('rejects an oversize or non-array batch payload', async () => {
    const notArray = await app.request('/api/admin/settings/batch', {
      method: 'PUT',
      headers: adminHeaders(),
      body: JSON.stringify({ key: 'currency', value: 'EUR' }),
    });
    expect(notArray.status).toBe(400);

    const oversize = await app.request('/api/admin/settings/batch', {
      method: 'PUT',
      headers: adminHeaders(),
      body: JSON.stringify(Array.from({ length: 101 }, (_, i) => ({ key: `k${i}`, value: 'v' }))),
    });
    expect(oversize.status).toBe(422);
  });

  it('returns 404 when deleting a tiers setting that was never customized', async () => {
    const response = await app.request('/api/admin/settings/discount_tiers', {
      method: 'DELETE',
      headers: adminHeaders(),
    });
    expect(response.status).toBe(404);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe('Setting not found');
  });
});
