// Integration tests for the admin variant routes against a real Postgres.
// The unit suite mocks @lotr/db, so the slug uniqueness, the attribute
// foreign keys and the archive semantics have no coverage against the
// real schema. Skips automatically when the test database is unreachable.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { signAdminToken } from '../lib/auth-token';
import { app, applyMigrations, client, reachable, resetTables } from '../test-utils/test-server';

const authHeader = `Bearer ${signAdminToken('admin')}`;

async function seedAttribute(type: string, name: string): Promise<string> {
  const [attribute] = await client`
    insert into catalog_attributes (type, name, slug)
    values (${type}, ${name}, ${name.toLowerCase()})
    returning id
  `;
  return attribute.id;
}

function postVariant(body: unknown, auth = authHeader) {
  return app.request('/api/admin/variants', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: auth },
    body: JSON.stringify(body),
  });
}

describe.skipIf(!reachable)('admin variant routes (integration)', () => {
  beforeAll(async () => {
    await applyMigrations();
  });

  beforeEach(async () => {
    await resetTables();
  });

  afterAll(async () => {
    await client.end({ timeout: 5 });
  });

  it('creates a variant and links its attributes', async () => {
    const shapeId = await seedAttribute('shape', 'Round');

    const response = await postVariant({
      name: 'Round Soap',
      slug: 'round-soap',
      unitPrice: '9.99',
      attributes: [{ attributeId: shapeId, value: 'Round' }],
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as { variant: { id: string; slug: string } };
    expect(body.variant.slug).toBe('round-soap');

    const [row] = await client`
      select name, unit_price, enabled, archived from soap_variants where id = ${body.variant.id}
    `;
    expect(row.name).toBe('Round Soap');
    expect(row.unit_price).toBe('9.99');
    expect(row.enabled).toBe(true);
    expect(row.archived).toBe(false);

    const [link] = await client`
      select attribute_id, value from variant_attributes where variant_id = ${body.variant.id}
    `;
    expect(link.attribute_id).toBe(shapeId);
    expect(link.value).toBe('Round');
  });

  it('rejects a duplicate slug', async () => {
    const shapeId = await seedAttribute('shape', 'Round');
    const payload = {
      name: 'Round Soap',
      slug: 'round-soap',
      unitPrice: '9.99',
      attributes: [{ attributeId: shapeId, value: 'Round' }],
    };
    expect((await postVariant(payload)).status).toBe(201);

    const duplicate = await postVariant({ ...payload, name: 'Another Soap' });
    expect(duplicate.status).toBe(409);

    const [count] = await client`select count(*)::int as n from soap_variants`;
    expect(count.n).toBe(1);
  });

  it('rejects an unknown attribute id without creating the variant', async () => {
    const response = await postVariant({
      name: 'Round Soap',
      slug: 'round-soap',
      unitPrice: '9.99',
      attributes: [{ attributeId: crypto.randomUUID(), value: 'Round' }],
    });
    expect(response.status).toBe(400);

    const [count] = await client`select count(*)::int as n from soap_variants`;
    expect(count.n).toBe(0);
  });

  it('rejects an invalid payload', async () => {
    const shapeId = await seedAttribute('shape', 'Round');
    const badPrice = await postVariant({
      name: 'Round Soap',
      slug: 'round-soap',
      unitPrice: 'free',
      attributes: [{ attributeId: shapeId, value: 'Round' }],
    });
    expect(badPrice.status).toBe(400);

    const badSlug = await postVariant({
      name: 'Round Soap',
      slug: 'Round Soap',
      unitPrice: '9.99',
      attributes: [{ attributeId: shapeId, value: 'Round' }],
    });
    expect(badSlug.status).toBe(400);

    const noAttributes = await postVariant({
      name: 'Round Soap',
      slug: 'round-soap',
      unitPrice: '9.99',
      attributes: [],
    });
    expect(noAttributes.status).toBe(400);
  });

  it('requires an admin token', async () => {
    const shapeId = await seedAttribute('shape', 'Round');
    const response = await postVariant(
      {
        name: 'Round Soap',
        slug: 'round-soap',
        unitPrice: '9.99',
        attributes: [{ attributeId: shapeId, value: 'Round' }],
      },
      'Bearer wrong-token',
    );
    expect(response.status).toBe(401);
  });

  it('lists variants with their attributes', async () => {
    const shapeId = await seedAttribute('shape', 'Round');
    await postVariant({
      name: 'Round Soap',
      slug: 'round-soap',
      unitPrice: '9.99',
      attributes: [{ attributeId: shapeId, value: 'Round' }],
    });

    const response = await app.request('/api/admin/variants', {
      headers: { Authorization: authHeader },
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      variants: Array<{ slug: string; attributes: Array<{ value: string }> }>;
    };
    expect(body.variants).toHaveLength(1);
    expect(body.variants[0].attributes[0].value).toBe('Round');
  });

  it('updates a variant and rejects a slug that another variant already uses', async () => {
    const shapeId = await seedAttribute('shape', 'Round');
    const created = (await (
      await postVariant({
        name: 'Round Soap',
        slug: 'round-soap',
        unitPrice: '9.99',
        attributes: [{ attributeId: shapeId, value: 'Round' }],
      })
    ).json()) as { variant: { id: string } };
    await postVariant({
      name: 'Square Soap',
      slug: 'square-soap',
      unitPrice: '11.00',
      attributes: [{ attributeId: shapeId, value: 'Square' }],
    });

    const updated = await app.request(`/api/admin/variants/${created.variant.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: authHeader },
      body: JSON.stringify({ name: 'Round Soap Deluxe', unitPrice: '12.50' }),
    });
    expect(updated.status).toBe(200);

    const [row] = await client`
      select name, unit_price from soap_variants where id = ${created.variant.id}
    `;
    expect(row.name).toBe('Round Soap Deluxe');
    expect(row.unit_price).toBe('12.50');

    const conflict = await app.request(`/api/admin/variants/${created.variant.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: authHeader },
      body: JSON.stringify({ slug: 'square-soap' }),
    });
    expect(conflict.status).toBe(409);

    const missing = await app.request(`/api/admin/variants/${crypto.randomUUID()}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: authHeader },
      body: JSON.stringify({ name: 'Nope' }),
    });
    expect(missing.status).toBe(404);
  });

  it('archives a variant so the public catalog stops serving it', async () => {
    const shapeId = await seedAttribute('shape', 'Round');
    const created = (await (
      await postVariant({
        name: 'Round Soap',
        slug: 'round-soap',
        unitPrice: '9.99',
        attributes: [{ attributeId: shapeId, value: 'Round' }],
      })
    ).json()) as { variant: { id: string } };

    const before = (await (await app.request('/api/catalog')).json()) as {
      variants: unknown[];
    };
    expect(before.variants).toHaveLength(1);

    const deleted = await app.request(`/api/admin/variants/${created.variant.id}`, {
      method: 'DELETE',
      headers: { Authorization: authHeader },
    });
    expect(deleted.status).toBe(200);

    const [row] = await client`select archived from soap_variants where id = ${created.variant.id}`;
    expect(row.archived).toBe(true);

    const after = (await (await app.request('/api/catalog')).json()) as { variants: unknown[] };
    expect(after.variants).toHaveLength(0);
  });
});
