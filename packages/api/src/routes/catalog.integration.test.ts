// Integration tests for the public catalog endpoint against a real
// Postgres. The unit suite mocks @lotr/db, so the grouping, the
// visibility rules and the settings filter have no coverage against the
// real schema. Skips automatically when the test database is unreachable.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_DISCOUNT_TIERS } from '../lib/discount-tiers';
import { app, applyMigrations, client, reachable, resetTables } from '../test-utils/test-server';

async function seedAttribute(
  type: string,
  name: string,
  opts: { slug?: string; displayOrder?: number; archived?: boolean } = {},
): Promise<string> {
  const { slug = name.toLowerCase(), displayOrder = 0, archived = false } = opts;
  const [attribute] = await client`
    insert into catalog_attributes (type, name, slug, display_order, archived)
    values (${type}, ${name}, ${slug}, ${displayOrder}, ${archived})
    returning id
  `;
  return attribute.id;
}

async function seedVariantWithAttributes(
  name: string,
  attributes: Array<{ attributeId: string; value: string }>,
  opts: { unitPrice?: string; enabled?: boolean; archived?: boolean } = {},
): Promise<string> {
  const { unitPrice = '9.99', enabled = true, archived = false } = opts;
  const [variant] = await client`
    insert into soap_variants (name, slug, unit_price, enabled, archived)
    values (${name}, ${name.toLowerCase()}, ${unitPrice}, ${enabled}, ${archived})
    returning id
  `;
  for (const attribute of attributes) {
    await client`
      insert into variant_attributes (variant_id, attribute_id, value)
      values (${variant.id}, ${attribute.attributeId}, ${attribute.value})
    `;
  }
  return variant.id;
}

describe.skipIf(!reachable)('GET /api/catalog (integration)', () => {
  beforeAll(async () => {
    await applyMigrations();
  });

  beforeEach(async () => {
    await resetTables();
  });

  afterAll(async () => {
    await client.end({ timeout: 5 });
  });

  it('groups attributes by type and returns the variants with their attributes', async () => {
    const shapeId = await seedAttribute('shape', 'Round', { displayOrder: 1 });
    const scentId = await seedAttribute('scent', 'Lavender', { displayOrder: 2 });
    await seedVariantWithAttributes('Round Lavender', [
      { attributeId: shapeId, value: 'Round' },
      { attributeId: scentId, value: 'Lavender' },
    ]);

    const response = await app.request('/api/catalog');
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      attributes: Record<string, Array<{ name: string; displayOrder: number }>>;
      variants: Array<{ name: string; attributes: Array<{ value: string }> }>;
      settings: Record<string, unknown>;
    };

    expect(Object.keys(body.attributes).sort()).toEqual(['scent', 'shape']);
    expect(body.attributes.shape[0].name).toBe('Round');
    expect(body.attributes.shape[0].displayOrder).toBe(1);
    expect(body.variants).toHaveLength(1);
    expect(body.variants[0].name).toBe('Round Lavender');
    expect(body.variants[0].attributes.map((a) => a.value).sort()).toEqual(['Lavender', 'Round']);
  });

  it('hides archived attributes and disabled or archived variants', async () => {
    const visible = await seedAttribute('shape', 'Square');
    await seedAttribute('shape', 'Archived Shape', { archived: true });
    await seedVariantWithAttributes('Visible', [{ attributeId: visible, value: 'Square' }]);
    await seedVariantWithAttributes('Disabled', [], { enabled: false });
    await seedVariantWithAttributes('Archived', [], { archived: true });

    const response = await app.request('/api/catalog');
    const body = (await response.json()) as {
      attributes: Record<string, Array<{ name: string }>>;
      variants: Array<{ name: string }>;
    };

    expect(body.attributes.shape.map((a) => a.name)).toEqual(['Square']);
    expect(body.variants.map((v) => v.name)).toEqual(['Visible']);
  });

  it('returns only the public settings', async () => {
    await client`
      insert into commerce_settings (key, value)
      values ('shop_open', 'true'), ('currency', '"EUR"'), ('discount_tiers', '[]')
    `;
    await client`
      insert into commerce_settings (key, value)
      values ('admin_secret', '"do-not-leak"')
    `;

    const response = await app.request('/api/catalog');
    const body = (await response.json()) as { settings: Record<string, unknown> };

    expect(body.settings.shop_open).toBe(true);
    expect(body.settings.currency).toBe('EUR');
    expect(body.settings.discount_tiers).toEqual([]);
    expect(body.settings.admin_secret).toBeUndefined();
  });

  it('publishes the platform default discount tiers when none are configured', async () => {
    const response = await app.request('/api/catalog');
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      settings: { discount_tiers?: Array<{ minItems: number; percent: number }> };
    };

    expect(body.settings.discount_tiers).toEqual(DEFAULT_DISCOUNT_TIERS);
  });

  it('publishes the configured discount tiers', async () => {
    await client`
      insert into commerce_settings (key, value)
      values ('discount_tiers', ${JSON.stringify([{ minItems: 3, percent: 20 }])})
    `;

    const response = await app.request('/api/catalog');
    const body = (await response.json()) as {
      settings: { discount_tiers?: Array<{ minItems: number; percent: number }> };
    };

    expect(body.settings.discount_tiers).toEqual([{ minItems: 3, percent: 20 }]);
  });

  it('drops settings that are too large to serve publicly', async () => {
    await client`
      insert into commerce_settings (key, value)
      values ('currency', ${JSON.stringify('x'.repeat(5000))})
    `;

    const response = await app.request('/api/catalog');
    const body = (await response.json()) as { settings: Record<string, unknown> };

    expect(body.settings.currency).toBeUndefined();
  });

  it('serves an empty catalog without error', async () => {
    const response = await app.request('/api/catalog');
    expect(response.status).toBe(200);
    const body = (await response.json()) as { attributes: unknown; variants: unknown[] };
    expect(body.attributes).toEqual({});
    expect(body.variants).toEqual([]);
  });
});
