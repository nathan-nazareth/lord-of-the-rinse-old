import { Hono } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@lotr/db/admin', async () => {
  const { createAdminDbModule } = await import('../test-utils/admin-db-mock');
  return createAdminDbModule();
});

import { signAdminToken } from '../lib/auth-token';
import { adminDbState, resetAdminDb } from '../test-utils/admin-db-mock';
import optionsRoutes from './admin-options';

const app = new Hono().route('/api/admin/options', optionsRoutes);
const auth = () => ({ Authorization: `Bearer ${signAdminToken('admin')}` });

const put = (body: unknown) =>
  app.request('/api/admin/options', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...auth() },
    body: JSON.stringify(body),
  });

const valid = { minPrice: 500, maxPrice: 5000, minSize: 50, maxSize: 500 };

describe('Admin options', () => {
  beforeEach(() => {
    resetAdminDb();
  });

  it('requires an admin token', async () => {
    const res = await app.request('/api/admin/options');

    expect(res.status).toBe(401);
  });

  it('answers 404 when the options were never configured', async () => {
    const res = await app.request('/api/admin/options', { headers: auth() });

    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: string }).error).toBe('Options not configured');
  });

  it('stores the options and serves them back', async () => {
    const res = await put(valid);

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject(valid);

    const read = await app.request('/api/admin/options', { headers: auth() });
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject(valid);
    expect(adminDbState().options).toMatchObject(valid);
  });

  it('updates the options instead of adding a second row', async () => {
    await put(valid);
    const res = await put({ ...valid, minPrice: 700 });

    expect(res.status).toBe(200);
    const read = await app.request('/api/admin/options', { headers: auth() });
    expect(await read.json()).toMatchObject({ minPrice: 700, maxPrice: 5000 });
  });

  it.each([
    ['minPrice', { ...valid, minPrice: -1 }],
    ['maxPrice', { ...valid, maxPrice: 1_000_001 }],
    ['minSize', { ...valid, minSize: 12.5 }],
    ['maxSize', { ...valid, maxSize: '500' }],
  ])('rejects an out-of-range %s', async (field, body) => {
    const res = await put(body);

    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toContain(field);
  });

  it('rejects a body that is missing a field', async () => {
    const res = await put({ minPrice: 500 });

    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toContain('maxPrice');
  });

  it('rejects a price range that is inverted', async () => {
    const res = await put({ ...valid, minPrice: 5000, maxPrice: 500 });

    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toBe(
      'maxPrice must be >= minPrice',
    );
  });

  it('rejects a size range that is inverted', async () => {
    const res = await put({ ...valid, minSize: 500, maxSize: 50 });

    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toBe('maxSize must be >= minSize');
  });

  it('rejects a body that is not JSON', async () => {
    const res = await app.request('/api/admin/options', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...auth() },
      body: 'not json',
    });

    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('Invalid JSON body');
  });

  it('rejects a body that is not an object', async () => {
    const res = await app.request('/api/admin/options', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...auth() },
      body: JSON.stringify('nope'),
    });

    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('Invalid JSON body');
  });
});
