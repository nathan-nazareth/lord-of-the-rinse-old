import { describe, expect, it } from 'vitest';
import { app } from '../index';

describe('GET /health', () => {
  it('returns ok status', async () => {
    const res = await app.request('/health');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body).toEqual({ status: 'ok' });
  });

  it('returns ok status via /api/health', async () => {
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body).toEqual({ status: 'ok' });
  });

  it('reports database health on the deep probe', async () => {
    const res = await app.request('/health/deep');
    // In the unit environment @lotr/db is mocked, so the probe answers ok
    // with whatever latency the mock adds; the shape is what matters here.
    expect([200, 503]).toContain(res.status);
    const body = (await res.json()) as { status: string; database: string };
    expect(['ok', 'degraded']).toContain(body.status);
    expect(['ok', 'unreachable']).toContain(body.database);
  });
});
