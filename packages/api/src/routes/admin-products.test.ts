import { Hono } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@lotr/db/admin', async () => {
  const { createAdminDbModule } = await import('../test-utils/admin-db-mock');
  return createAdminDbModule();
});

vi.mock('drizzle-orm', async () => {
  const { createDrizzleEqMock } = await import('../test-utils/admin-db-mock');
  return createDrizzleEqMock();
});

import { signAdminToken } from '../lib/auth-token';
import { adminDbState, resetAdminDb } from '../test-utils/admin-db-mock';
import productsRoutes from './admin-products';

const app = new Hono().route('/api/admin/products', productsRoutes);
const auth = () => ({ Authorization: `Bearer ${signAdminToken('admin')}` });

const valid = {
  name: ' Lavender ',
  color: ' Ivory ',
  scent: ' Lavender ',
  shape: ' Square ',
  weight: 100,
  price: 1500,
};

const post = (body: unknown) =>
  app.request('/api/admin/products', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...auth() },
    body: JSON.stringify(body),
  });

describe('Admin products', () => {
  beforeEach(() => {
    resetAdminDb();
  });

  it('requires an admin token', async () => {
    const res = await app.request('/api/admin/products');

    expect(res.status).toBe(401);
  });

  it('starts with an empty list', async () => {
    const res = await app.request('/api/admin/products', { headers: auth() });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  it('creates a product with trimmed fields', async () => {
    const res = await post(valid);

    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      name: string;
      color: string;
      scent: string;
      shape: string;
      weight: number;
      price: number;
    };
    expect(body.name).toBe('Lavender');
    expect(body.color).toBe('Ivory');
    expect(body.scent).toBe('Lavender');
    expect(body.shape).toBe('Square');
    expect(body.weight).toBe(100);
    expect(body.price).toBe(1500);
  });

  it.each(['name', 'color', 'scent', 'shape'])('rejects a product without a %s', async (field) => {
    const body = { ...valid, [field]: undefined };
    const res = await post(body);

    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toBe('Invalid product fields');
  });

  it('rejects a blank field', async () => {
    const res = await post({ ...valid, name: '   ' });

    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toBe('Invalid product fields');
  });

  it('rejects a weight that is not a number', async () => {
    const res = await post({ ...valid, weight: '100' });

    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toBe('weight must be a number');
  });

  it('rejects a price that is not a number', async () => {
    const res = await post({ ...valid, price: '1500' });

    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toBe('price must be a number');
  });

  it('rejects a missing weight', async () => {
    const res = await post({ ...valid, weight: undefined });

    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toBe('weight is required');
  });

  it('rejects a missing price', async () => {
    const res = await post({ ...valid, price: null });

    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toBe('price is required');
  });

  it.each([
    [12.5, 1500],
    [-1, 1500],
    [100, 12.5],
    [100, -1],
  ])('rejects the weight/price pair %s/%s', async (weight, price) => {
    const res = await post({ ...valid, weight, price });

    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toBe(
      'Weight and price must be non-negative integers',
    );
  });

  it('rejects a price outside the configured bounds', async () => {
    adminDbState().options = {
      id: 1,
      minPrice: 500,
      maxPrice: 5000,
      minSize: 50,
      maxSize: 500,
      updatedAt: new Date().toISOString(),
    };

    const res = await post({ ...valid, price: 10 });

    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toBe(
      'Price must be between 500 and 5000',
    );
  });

  it('rejects a weight outside the configured bounds', async () => {
    adminDbState().options = {
      id: 1,
      minPrice: 500,
      maxPrice: 5000,
      minSize: 50,
      maxSize: 500,
      updatedAt: new Date().toISOString(),
    };

    const res = await post({ ...valid, weight: 10 });

    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toBe(
      'Weight must be between 50 and 500',
    );
  });

  it('rejects a body that is not JSON', async () => {
    const res = await app.request('/api/admin/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth() },
      body: 'not json',
    });

    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('Invalid JSON body');
  });

  it('deletes a product', async () => {
    const created = (await (await post(valid)).json()) as { id: number };

    const res = await app.request(`/api/admin/products/${created.id}`, {
      method: 'DELETE',
      headers: auth(),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(adminDbState().products).toHaveLength(0);
  });

  it('answers 404 when deleting a product that does not exist', async () => {
    const res = await app.request('/api/admin/products/999', {
      method: 'DELETE',
      headers: auth(),
    });

    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: string }).error).toBe('Product not found');
  });

  it('rejects a delete with an invalid id', async () => {
    const res = await app.request('/api/admin/products/abc', {
      method: 'DELETE',
      headers: auth(),
    });

    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('Invalid id');
  });
});
