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
import discountsRoutes from './admin-discounts';

const app = new Hono().route('/api/admin/discounts', discountsRoutes);
const auth = () => ({ Authorization: `Bearer ${signAdminToken('admin')}` });

const post = (body: unknown) =>
  app.request('/api/admin/discounts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...auth() },
    body: JSON.stringify(body),
  });

describe('Admin discounts', () => {
  beforeEach(() => {
    resetAdminDb();
  });

  it('requires an admin token', async () => {
    const res = await app.request('/api/admin/discounts');

    expect(res.status).toBe(401);
  });

  it('starts with an empty list', async () => {
    const res = await app.request('/api/admin/discounts', { headers: auth() });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  it('creates a discount', async () => {
    const res = await post({ percentage: 10, description: '  Bulk of 10  ' });

    expect(res.status).toBe(201);
    const body = (await res.json()) as { percentage: number; description: string; active: number };
    expect(body.percentage).toBe(10);
    expect(body.description).toBe('Bulk of 10');
    expect(body.active).toBe(1);
    expect(adminDbState().discounts).toHaveLength(1);
  });

  it.each([
    ['no', 0],
    ['false', 0],
    ['off', 0],
    ['0', 0],
    [false, 0],
    [0, 0],
    ['yes', 1],
    [true, 1],
  ])('normalises active=%s to %s', async (active, expected) => {
    const res = await post({ percentage: 10, description: 'Bulk', active });

    expect(res.status).toBe(201);
    expect(((await res.json()) as { active: number }).active).toBe(expected);
  });

  it('rejects an active value it cannot normalise', async () => {
    const res = await post({ percentage: 10, description: 'Bulk', active: null });

    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toBe(
      'active must be a boolean, number, or string ("true"/"false")',
    );
  });

  it('rejects a missing description', async () => {
    const res = await post({ percentage: 10 });

    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toContain('Description is required');
  });

  it.each([-1, 101, 12.5, '10'])('rejects the percentage %s', async (percentage) => {
    const res = await post({ percentage, description: 'Bulk' });

    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toContain('Percentage must be');
  });

  it('rejects a body that is not JSON', async () => {
    const res = await app.request('/api/admin/discounts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth() },
      body: 'not json',
    });

    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('Invalid JSON body');
  });

  it('updates a discount', async () => {
    const created = (await (await post({ percentage: 10, description: 'Bulk' })).json()) as {
      id: number;
    };

    const res = await app.request(`/api/admin/discounts/${created.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...auth() },
      body: JSON.stringify({ percentage: 20, active: 'off' }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { percentage: number; active: number; description: string };
    expect(body.percentage).toBe(20);
    expect(body.active).toBe(0);
    expect(body.description).toBe('Bulk');
  });

  it('rejects an update with an invalid id', async () => {
    const res = await app.request('/api/admin/discounts/abc', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...auth() },
      body: JSON.stringify({ percentage: 20 }),
    });

    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('Invalid id');
  });

  it('answers 404 when the discount does not exist', async () => {
    const res = await app.request('/api/admin/discounts/999', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...auth() },
      body: JSON.stringify({ percentage: 20 }),
    });

    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: string }).error).toBe('Discount not found');
  });

  it('deletes a discount', async () => {
    const created = (await (await post({ percentage: 10, description: 'Bulk' })).json()) as {
      id: number;
    };

    const res = await app.request(`/api/admin/discounts/${created.id}`, {
      method: 'DELETE',
      headers: auth(),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(adminDbState().discounts).toHaveLength(0);

    const again = await app.request(`/api/admin/discounts/${created.id}`, {
      method: 'DELETE',
      headers: auth(),
    });
    expect(again.status).toBe(404);
  });

  it('rejects a delete with an invalid id', async () => {
    const res = await app.request('/api/admin/discounts/0', {
      method: 'DELETE',
      headers: auth(),
    });

    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('Invalid id');
  });
});
