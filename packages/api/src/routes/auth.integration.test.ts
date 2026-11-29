import { beforeAll, describe, expect, it } from 'vitest';
import { app, applyMigrations, reachable } from '../test-utils/test-server';

// The customer account backend (better-auth) is mounted but the storefront
// has no account UI, so the only behaviour worth locking down is that the
// public sign-up stays closed and the route forwards better-auth verbatim.
describe.skipIf(!reachable)('Auth - customer accounts', () => {
  const post = (path: string, body: unknown) =>
    app.request(`/api/auth${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  beforeAll(async () => {
    await applyMigrations();
  });

  it('rejects a public sign-up', async () => {
    const res = await post('/sign-up/email', {
      email: 'someone@example.com',
      password: 'a-very-long-password',
      name: 'Someone',
    });

    expect(res.status).toBe(403);
    expect(await res.text()).toContain('Public sign-up is disabled');
  });

  it('refuses to sign in an unknown user', async () => {
    const res = await post('/sign-in/email', {
      email: 'nobody@example.com',
      password: 'a-very-long-password',
    });

    expect(res.status).toBe(401);
  });

  it('answers with an empty session when no cookie is sent', async () => {
    const res = await app.request('/api/auth/get-session');

    expect(res.status).toBe(200);
    expect(await res.json()).toBeNull();
  });

  it('forwards unknown endpoints to better-auth', async () => {
    const res = await post('/not-a-real-endpoint', {});

    expect(res.status).toBe(404);
  });
});
