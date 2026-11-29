import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  adminToken,
  app,
  applyMigrations,
  reachable,
  resetTables,
} from '../test-utils/test-server';

interface Attribute {
  id: string;
  type: string;
  name: string;
  slug: string;
  displayOrder: number;
  archived: boolean;
}

describe.skipIf(!reachable)('Attributes - admin API', () => {
  const auth = () => ({ Authorization: `Bearer ${adminToken()}` });

  const json = (body: unknown) => ({
    headers: { 'Content-Type': 'application/json', ...auth() },
    body: JSON.stringify(body),
  });

  const create = (body: unknown) =>
    app.request('/api/admin/attributes', { method: 'POST', ...json(body) });

  beforeAll(async () => {
    await applyMigrations();
  });

  beforeEach(async () => {
    await resetTables();
  });

  it('requires an admin token', async () => {
    const res = await app.request('/api/admin/attributes');

    expect(res.status).toBe(401);
  });

  it('creates an attribute and lists it', async () => {
    const res = await create({ type: 'scent', name: 'Lavender', slug: 'lavender' });

    expect(res.status).toBe(201);
    const { attribute } = (await res.json()) as { attribute: Attribute };
    expect(attribute).toMatchObject({
      type: 'scent',
      name: 'Lavender',
      slug: 'lavender',
      displayOrder: 0,
      archived: false,
    });

    const list = await app.request('/api/admin/attributes', { headers: auth() });
    expect(list.status).toBe(200);
    const body = (await list.json()) as { attributes: Attribute[] };
    expect(body.attributes).toHaveLength(1);
    expect(body.attributes[0].slug).toBe('lavender');
  });

  it('rejects a duplicate slug', async () => {
    await create({ type: 'scent', name: 'Lavender', slug: 'lavender' });

    const res = await create({ type: 'color', name: 'Lavender', slug: 'lavender' });

    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toContain('already exists');
  });

  it('rejects a body that does not match the schema', async () => {
    const res = await create({ type: 'fragrance', name: 'Lavender', slug: 'lavender' });

    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('Validation failed');
  });

  it('updates the name and the display order', async () => {
    const { attribute } = (await (
      await create({ type: 'shape', name: 'Square', slug: 'square', displayOrder: 2 })
    ).json()) as { attribute: Attribute };

    const res = await app.request(`/api/admin/attributes/${attribute.id}`, {
      method: 'PATCH',
      ...json({ name: 'Square Bar', displayOrder: 5 }),
    });

    expect(res.status).toBe(200);
    const { attribute: updated } = (await res.json()) as { attribute: Attribute };
    expect(updated.name).toBe('Square Bar');
    expect(updated.displayOrder).toBe(5);
    expect(updated.slug).toBe('square');
  });

  it('rejects an update with an id that is not a uuid', async () => {
    const res = await app.request('/api/admin/attributes/not-a-uuid', {
      method: 'PATCH',
      ...json({ name: 'Nope' }),
    });

    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('Invalid ID format');
  });

  it('answers 404 when updating an attribute that does not exist', async () => {
    const res = await app.request(`/api/admin/attributes/${crypto.randomUUID()}`, {
      method: 'PATCH',
      ...json({ name: 'Ghost' }),
    });

    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: string }).error).toBe('Attribute not found');
  });

  it('archives an attribute instead of deleting it', async () => {
    const { attribute } = (await (
      await create({ type: 'color', name: 'Ivory', slug: 'ivory' })
    ).json()) as { attribute: Attribute };

    const res = await app.request(`/api/admin/attributes/${attribute.id}`, {
      method: 'DELETE',
      headers: auth(),
    });

    expect(res.status).toBe(200);
    const { attribute: archived } = (await res.json()) as { attribute: Attribute };
    expect(archived.archived).toBe(true);

    // The plain list hides the archived row; the explicit flag brings it back.
    const list = await app.request('/api/admin/attributes', { headers: auth() });
    const body = (await list.json()) as { attributes: Attribute[] };
    expect(body.attributes.find((entry) => entry.id === attribute.id)).toBeUndefined();

    const all = await app.request('/api/admin/attributes?includeArchived=true', {
      headers: auth(),
    });
    const everything = (await all.json()) as { attributes: Attribute[] };
    expect(everything.attributes.find((entry) => entry.id === attribute.id)?.archived).toBe(
      true,
    );
  });

  it('narrows the list by type and rejects an unknown type', async () => {
    await create({ type: 'shape', name: 'Square', slug: 'square' });
    await create({ type: 'scent', name: 'Lavender', slug: 'lavender' });

    const shapes = await app.request('/api/admin/attributes?type=shape', { headers: auth() });
    expect(shapes.status).toBe(200);
    const shapeBody = (await shapes.json()) as { attributes: Attribute[] };
    expect(shapeBody.attributes.map((entry) => entry.slug)).toEqual(['square']);

    const bad = await app.request('/api/admin/attributes?type=fragrance', { headers: auth() });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toBe('Invalid type filter');
  });

  it('orders the list by display order and then by name', async () => {
    await create({ type: 'shape', name: 'Oval', slug: 'oval', displayOrder: 2 });
    await create({ type: 'shape', name: 'Heart', slug: 'heart', displayOrder: 1 });
    await create({ type: 'shape', name: 'Bar', slug: 'bar', displayOrder: 2 });

    const res = await app.request('/api/admin/attributes', { headers: auth() });
    const body = (await res.json()) as { attributes: Attribute[] };
    expect(body.attributes.map((entry) => entry.slug)).toEqual(['heart', 'bar', 'oval']);
  });

  it('answers 404 when archiving an attribute that does not exist', async () => {
    const res = await app.request(`/api/admin/attributes/${crypto.randomUUID()}`, {
      method: 'DELETE',
      headers: auth(),
    });

    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: string }).error).toBe('Attribute not found');
  });
});
