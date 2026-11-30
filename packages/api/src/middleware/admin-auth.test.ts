import { Hono } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { signAdminToken, verifyAdminToken } = vi.hoisted(() => ({
  signAdminToken: vi.fn<(sub: string, ttlSeconds: number) => string>(),
  verifyAdminToken: vi.fn<(token: string) => { sub: string } | null>(),
}));

vi.mock('../lib/auth-token', () => ({ signAdminToken, verifyAdminToken }));

const { adminAuth } = await import('./admin-auth');

function app() {
  return new Hono<{ Variables: { user: { id: string; role: string } } }>()
    .use('/admin/*', adminAuth)
    .get('/admin/ping', (c) => c.json({ user: c.get('user') }));
}

describe('adminAuth middleware', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.ADMIN_TOKEN_SECRET = 'secret-at-least-16-chars';
  });

  it('rejects a missing Authorization header', async () => {
    const res = await app().request('/admin/ping');
    expect(res.status).toBe(401);
    expect(verifyAdminToken).not.toHaveBeenCalled();
  });

  it('rejects a non-bearer scheme', async () => {
    const res = await app().request('/admin/ping', {
      headers: { Authorization: 'Basic dXNlcjpwYXNz' },
    });
    expect(res.status).toBe(401);
    expect(verifyAdminToken).not.toHaveBeenCalled();
  });

  it('rejects a bare "Bearer" with no token', async () => {
    const res = await app().request('/admin/ping', {
      headers: { Authorization: 'Bearer   ' },
    });
    expect(res.status).toBe(401);
    expect(verifyAdminToken).not.toHaveBeenCalled();
  });

  it('returns 503 when ADMIN_TOKEN_SECRET is unset', async () => {
    delete process.env.ADMIN_TOKEN_SECRET;
    const res = await app().request('/admin/ping', {
      headers: { Authorization: 'Bearer whatever' },
    });
    expect(res.status).toBe(503);
    expect(verifyAdminToken).not.toHaveBeenCalled();
  });

  it('rejects an invalid token without setting the user', async () => {
    verifyAdminToken.mockReturnValueOnce(null);
    const res = await app().request('/admin/ping', {
      headers: { Authorization: 'Bearer expired-token' },
    });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Invalid or expired admin token' });
    expect(verifyAdminToken).toHaveBeenCalledWith('expired-token');
  });

  it('accepts a valid token and attaches the admin user', async () => {
    verifyAdminToken.mockReturnValueOnce({ sub: 'admin-1' });
    const res = await app().request('/admin/ping', {
      headers: { Authorization: 'Bearer good-token' },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ user: { id: 'admin-1', role: 'admin' } });
  });

  it('trims whitespace around the token', async () => {
    verifyAdminToken.mockReturnValueOnce({ sub: 'admin-2' });
    const res = await app().request('/admin/ping', {
      headers: { Authorization: 'Bearer spaced-token  ' },
    });
    expect(res.status).toBe(200);
    expect(verifyAdminToken).toHaveBeenCalledWith('spaced-token');
  });
});
