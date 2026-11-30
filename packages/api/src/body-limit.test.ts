import { describe, expect, it } from 'vitest';
import { app } from './index';

describe('request body limit', () => {
  it('rejects a body over 1 MiB with 413', async () => {
    const fat = 'x'.repeat(1024 * 1024 + 100);
    const res = await app.request('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ padding: fat }),
    });
    expect(res.status).toBe(413);
  });

  it('lets a normal-sized request reach the routes', async () => {
    const res = await app.request('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [{ variantId: 'not-a-uuid', quantity: 1, displayName: 'x', unitPrice: '1.00' }],
        customerName: 'P',
        customerEmail: 'p@example.com',
      }),
    });
    // The body limit passes it through and Zod validation answers instead.
    expect(res.status).toBe(400);
  });
});
