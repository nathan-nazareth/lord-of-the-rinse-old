import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The middleware is a no-op while VITEST is set, so the limiter has to be
// built with the guard lifted. The guard is read when `rateLimit()` is
// called, so restoring the environment right after is enough.
function realRateLimit(options: { windowMs: number; max: number }) {
  return realRateLimitWith(rateLimit, options);
}

function realRateLimitWith(limiter: typeof rateLimit, options: Parameters<typeof rateLimit>[0]) {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevVitest = process.env.VITEST;
  delete process.env.VITEST;
  process.env.NODE_ENV = 'development';
  const middleware = limiter(options);
  process.env.NODE_ENV = prevNodeEnv;
  if (prevVitest === undefined) delete process.env.VITEST;
  else process.env.VITEST = prevVitest;
  return middleware;
}

const { rateLimit, resetRateLimit, closeRateLimit, bucketCount } = await import('./rate-limit');

const app = (options: { windowMs: number; max: number }) =>
  new Hono().use(realRateLimit(options)).get('/', (c) => c.json({ ok: true }));

const nestedApp = (
  outer: { windowMs: number; max: number },
  inner: { windowMs: number; max: number },
) =>
  new Hono()
    .use(realRateLimit(outer))
    .use(realRateLimit(inner))
    .get('/', (c) => c.json({ ok: true }));

describe('Rate limit middleware', () => {
  beforeEach(() => {
    resetRateLimit();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('lets the first requests through and blocks the one over the limit', async () => {
    const server = app({ windowMs: 60_000, max: 2 });

    expect((await server.request('/')).status).toBe(200);
    expect((await server.request('/')).status).toBe(200);

    const blocked = await server.request('/');
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('Retry-After')).toBeTruthy();
  });

  it('gives every client its own bucket', async () => {
    const server = app({ windowMs: 60_000, max: 1 });

    expect((await server.request('/', {}, { remoteAddr: '203.0.113.1' })).status).toBe(200);
    expect((await server.request('/', {}, { remoteAddr: '203.0.113.2' })).status).toBe(200);
    expect((await server.request('/', {}, { remoteAddr: '203.0.113.1' })).status).toBe(429);
  });

  it('starts a new window once the old one is over', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const server = app({ windowMs: 60_000, max: 1 });

    expect((await server.request('/')).status).toBe(200);
    expect((await server.request('/')).status).toBe(429);

    vi.setSystemTime(new Date('2026-01-01T00:01:01Z'));
    expect((await server.request('/')).status).toBe(200);
  });

  it('ignores the forwarded headers without a trusted proxy', async () => {
    const server = app({ windowMs: 60_000, max: 2 });

    // Without an allowlist the right-most forwarded address is used, so
    // these two requests share one bucket.
    const first = await server.request('/', {
      headers: { 'x-forwarded-for': '198.51.100.7, 203.0.113.9' },
    });
    const second = await server.request('/', {
      headers: { 'x-forwarded-for': '192.0.2.5, 203.0.113.9' },
    });
    const third = await server.request('/', {
      headers: { 'x-forwarded-for': '192.0.2.6, 203.0.113.9' },
    });

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(third.status).toBe(429);
  });

  it('ignores x-real-ip without a trusted proxy', async () => {
    const server = app({ windowMs: 60_000, max: 1 });

    expect((await server.request('/', { headers: { 'x-real-ip': '10.0.0.1' } })).status).toBe(200);
    // A different x-real-ip must not buy a new bucket.
    expect((await server.request('/', { headers: { 'x-real-ip': '10.0.0.2' } })).status).toBe(429);
  });

  it('separates the clients when the proxy is trusted', async () => {
    process.env.TRUSTED_PROXIES = '203.0.113.9';
    vi.resetModules();
    const fresh = await import('./rate-limit');
    fresh.resetRateLimit();
    const server = new Hono()
      .use(realRateLimitWith(fresh.rateLimit, { windowMs: 60_000, max: 2 }))
      .get('/', (c) => c.json({ ok: true }));

    // 203.0.113.9 is the trusted proxy, so the hop in front of it is the
    // client and the two requests land in different buckets.
    const first = await server.request('/', {
      headers: { 'x-forwarded-for': '198.51.100.7, 203.0.113.9' },
    });
    const second = await server.request('/', {
      headers: { 'x-forwarded-for': '198.51.100.8, 203.0.113.9' },
    });

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);

    delete process.env.TRUSTED_PROXIES;
  });

  it('counts each request once per limiter when two limiters nest', async () => {
    // Regression: the global /api/* limiter and a route limiter used to
    // share one bucket per IP, so every request counted twice against
    // the route budget and a 4/min route really allowed 2.
    const limited = nestedApp({ windowMs: 60_000, max: 100 }, { windowMs: 60_000, max: 4 });
    const statuses: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const res = await limited.request('/', { headers: { 'x-forwarded-for': '10.0.0.9' } });
      statuses.push(res.status);
    }
    expect(statuses).toEqual([200, 200, 200, 200]);
  });

  it('evicts buckets beyond the 50k cap instead of growing forever', {
    timeout: 120_000,
  }, async () => {
    const limiter = realRateLimitWith(rateLimit, {
      windowMs: 60_000,
      max: 10_000_000,
      keyBy: (c) => c.req.header('x-client') ?? 'shared',
    });
    const many = new Hono().use(limiter).get('/', (c) => c.json({ ok: true }));

    const total = 50_500;
    const chunkSize = 500;
    for (let start = 0; start < total; start += chunkSize) {
      await Promise.all(
        Array.from({ length: chunkSize }, (_, i) =>
          many.request('/', { headers: { 'x-client': `client-${start + i}` } }),
        ),
      );
    }

    // Every client minted its own bucket; the map must have shed the
    // soonest-expiring ones instead of keeping all 50_500.
    expect(bucketCount()).toBeLessThanOrEqual(50_000);
    expect(bucketCount()).toBeGreaterThan(0);
  });

  // The interval sweep itself is unreachable in tests by design: the module
  // refuses to start its timer while VITEST is set (a lingering interval
  // would keep vitest forks alive). The eviction logic it calls is covered
  // by the cap test above.

  it('still blocks when one limiter alone exceeds its own budget', async () => {
    const limited = nestedApp({ windowMs: 60_000, max: 100 }, { windowMs: 60_000, max: 2 });
    const statuses: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const res = await limited.request('/', { headers: { 'x-forwarded-for': '10.0.0.10' } });
      statuses.push(res.status);
    }
    expect(statuses).toEqual([200, 200, 429]);
  });
});
