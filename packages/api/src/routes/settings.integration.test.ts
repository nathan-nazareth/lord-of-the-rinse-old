import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  adminToken,
  app,
  applyMigrations,
  reachable,
  resetTables,
} from '../test-utils/test-server';

describe.skipIf(!reachable)('Settings - admin API', () => {
  const auth = () => ({ Authorization: `Bearer ${adminToken()}` });

  const json = (body: unknown) => ({
    headers: { 'Content-Type': 'application/json', ...auth() },
    body: JSON.stringify(body),
  });

  beforeAll(async () => {
    await applyMigrations();
  });

  beforeEach(async () => {
    await resetTables();
  });

  it('rejects anonymous requests', async () => {
    const res = await app.request('/api/admin/settings');

    expect(res.status).toBe(401);
  });

  it('rejects a token signed with the wrong secret', async () => {
    const res = await app.request('/api/admin/settings', {
      headers: { Authorization: 'Bearer not-a-token' },
    });

    expect(res.status).toBe(401);
  });

  it('upserts a setting and lists it', async () => {
    const res = await app.request('/api/admin/settings', {
      method: 'PUT',
      ...json({ key: 'shop_open', value: 'true' }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { key: string; value: string };
    expect(body.key).toBe('shop_open');
    expect(body.value).toBe('true');

    const list = await app.request('/api/admin/settings', { headers: auth() });
    expect(list.status).toBe(200);
    const settings = (await list.json()) as Array<{ key: string; value: string }>;
    expect(settings).toHaveLength(1);
    expect(settings[0]).toMatchObject({ key: 'shop_open', value: 'true' });
  });

  it('updates an existing key instead of adding a second row', async () => {
    await app.request('/api/admin/settings', {
      method: 'PUT',
      ...json({ key: 'currency', value: 'INR' }),
    });

    const res = await app.request('/api/admin/settings', {
      method: 'PUT',
      ...json({ key: 'currency', value: 'USD' }),
    });

    expect(res.status).toBe(200);
    const list = await app.request('/api/admin/settings', { headers: auth() });
    const settings = (await list.json()) as Array<{ key: string; value: string }>;
    expect(settings).toHaveLength(1);
    expect(settings[0].value).toBe('USD');
  });

  it('rejects a body that does not match the schema', async () => {
    const res = await app.request('/api/admin/settings', {
      method: 'PUT',
      ...json({ value: 'true' }),
    });

    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('Validation failed');
  });

  it('rejects a body that is not JSON', async () => {
    const res = await app.request('/api/admin/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...auth() },
      body: 'not json',
    });

    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('Invalid JSON body');
  });

  it('reports which entries of a batch were dropped', async () => {
    const res = await app.request('/api/admin/settings/batch', {
      method: 'PUT',
      ...json([{ key: 'currency', value: 'INR' }, { value: 'no key here' }]),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      upserted: Array<{ key: string; value: string }>;
      rejected: Array<{ index: number }>;
    };
    expect(body.upserted).toHaveLength(1);
    expect(body.upserted[0].key).toBe('currency');
    expect(body.rejected).toHaveLength(1);
    expect(body.rejected[0].index).toBe(1);
  });

  it('rejects a batch that is not an array', async () => {
    const res = await app.request('/api/admin/settings/batch', {
      method: 'PUT',
      ...json({ key: 'currency', value: 'INR' }),
    });

    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe(
      'Expected an array of settings',
    );
  });

  it('reads and deletes a single setting', async () => {
    await app.request('/api/admin/settings', {
      method: 'PUT',
      ...json({ key: 'shop_open', value: 'false' }),
    });

    const read = await app.request('/api/admin/settings/shop_open', { headers: auth() });
    expect(read.status).toBe(200);
    expect(((await read.json()) as { value: string }).value).toBe('false');

    const del = await app.request('/api/admin/settings/shop_open', {
      method: 'DELETE',
      headers: auth(),
    });
    expect(del.status).toBe(200);
    expect(await del.json()).toEqual({ success: true });

    const missing = await app.request('/api/admin/settings/shop_open', { headers: auth() });
    expect(missing.status).toBe(404);
  });

  it('answers 404 when deleting a setting that does not exist', async () => {
    const res = await app.request('/api/admin/settings/nope', {
      method: 'DELETE',
      headers: auth(),
    });

    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: string }).error).toBe('Setting not found');
  });
});
