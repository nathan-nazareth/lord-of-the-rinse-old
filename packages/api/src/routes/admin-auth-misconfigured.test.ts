import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../index';

const PASSWORD = 'testpassword-not-for-production-16+';

describe('Admin API - missing signing secret', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('reports a misconfigured admin API instead of a 500', async () => {
    vi.stubEnv('ADMIN_TOKEN_SECRET', '');

    const res = await app.request('/api/orders', {
      headers: { Authorization: 'Bearer some-token' },
    });

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'Admin API is not configured' });
  });

  it('reports a misconfigured login instead of a 500', async () => {
    vi.stubEnv('ADMIN_TOKEN_SECRET', '');

    const res = await app.request('/api/admin/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: PASSWORD }),
    });

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'Admin login is not configured' });
  });

  it('still rejects anonymous admin requests', async () => {
    const res = await app.request('/api/orders');

    expect(res.status).toBe(401);
  });
});
