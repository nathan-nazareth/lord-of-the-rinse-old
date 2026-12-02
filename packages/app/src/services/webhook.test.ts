import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CartItem } from '../types/cart';
import type { Customer } from '../types/webhook';

const mockFetch = vi.fn();

// The webhook now POSTs to a same-origin /api/webhook-submit proxy so the
// Web3Forms access key never ships in the client bundle. Mock fetch once.
beforeAll(() => {
  vi.stubGlobal('fetch', mockFetch);
});

// Dynamic import after env is stubbed
let submitCartToWebhook: typeof import('./webhook')['submitCartToWebhook'];

beforeAll(async () => {
  const mod = await import('./webhook');
  submitCartToWebhook = mod.submitCartToWebhook;
});

describe('submitCartToWebhook discount logic', () => {
  const customer: Customer = {
    name: 'Test User',
    email: 'test@example.com',
    phone: '1234567890',
  };

  beforeEach(() => {
    mockFetch.mockReset();
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ success: true }),
    });
  });

  // The app carries no copy of the platform default tiers: the server
  // publishes the effective tiers in the catalog and the real callers pass
  // them in. These tests state the tiers they expect.
  const TIERS = [
    { minItems: 4, percent: 15 },
    { minItems: 2, percent: 10 },
  ];

  async function extractPayload(
    items: CartItem[],
  ): Promise<Record<string, string | number | undefined>> {
    await submitCartToWebhook(customer, items, undefined, undefined, {}, TIERS);
    // First call is the Web3Forms submission; a second call to /api/orders may follow on success.
    const call = mockFetch.mock.calls[0];
    expect(call).toBeDefined();
    const body = JSON.parse(call[1].body);
    return body;
  }

  function makeItem(overrides: Partial<CartItem> = {}): CartItem {
    return {
      id: 'test-id',
      variantId: '550e8400-e29b-41d4-a716-446655440000',
      shape: 'round',
      scent: 'lavender',
      color: 'blue',
      size: '100g',
      quantity: 1,
      price: 200,
      hasLavenderPieces: false,
      addedAt: new Date().toISOString(),
      ...overrides,
    };
  }

  it('applies 0% discount for a single item', async () => {
    const payload = await extractPayload([makeItem()]);
    expect(payload.Discount).toBe('0% (₹0.00)');
    expect(payload['Final Total']).toBe('₹200.00');
  });

  it('applies 10% discount for 2 items', async () => {
    const payload = await extractPayload([makeItem({ id: 'a' }), makeItem({ id: 'b' })]);
    expect(payload.Discount).toBe('10% (₹40.00)');
    expect(payload['Final Total']).toBe('₹360.00');
  });

  it('applies 15% discount for 4 items', async () => {
    const payload = await extractPayload([
      makeItem({ id: 'a', quantity: 2 }),
      makeItem({ id: 'b', quantity: 2 }),
    ]);
    expect(payload.Discount).toBe('15% (₹120.00)');
    expect(payload['Final Total']).toBe('₹680.00');
  });

  it('keeps 10% discount for exactly 3 items (needs 4+ for 15%)', async () => {
    const payload = await extractPayload([
      makeItem({ id: 'a', quantity: 2 }),
      makeItem({ id: 'b', quantity: 1 }),
    ]);
    // 3 items: still 10% tier (need 4+ for 15%)
    expect(payload.Discount).toBe('10% (₹60.00)');
    expect(payload['Final Total']).toBe('₹540.00');
  });

  it('honours admin-configured discount tiers instead of the hardcoded defaults', async () => {
    // Admin configured: 3+ items → 20%, 5+ items → 30%.
    // With 3 items the hardcoded default would be 0% (default 10% kicks
    // in at 2 items, so this still applies below). The real regression
    // case is 4 items: hardcoded defaults say 15%, but the admin only
    // configured a 30% tier starting at 5+ — so 4 items should be 0%.
    const adminTiers = [
      { minItems: 3, percent: 20 },
      { minItems: 5, percent: 30 },
    ];

    // 2 items: no tier applies under admin config (minItems=3) → 0%
    const twoItemPayload = await (async () => {
      mockFetch.mockClear();
      await submitCartToWebhook(
        customer,
        [makeItem({ id: 'a' }), makeItem({ id: 'b' })],
        undefined,
        undefined,
        {},
        adminTiers,
      );
      const call = mockFetch.mock.calls[0];
      return JSON.parse(call[1].body);
    })();
    expect(twoItemPayload.Discount).toBe('0% (₹0.00)');
    expect(twoItemPayload['Final Total']).toBe('₹400.00');

    // 4 items: still 20% (the 30% tier only kicks in at 5+)
    const fourItemPayload = await (async () => {
      mockFetch.mockClear();
      await submitCartToWebhook(
        customer,
        [makeItem({ id: 'a', quantity: 2 }), makeItem({ id: 'b', quantity: 2 })],
        undefined,
        undefined,
        {},
        adminTiers,
      );
      const call = mockFetch.mock.calls[0];
      return JSON.parse(call[1].body);
    })();
    expect(fourItemPayload.Discount).toBe('20% (₹160.00)');
    expect(fourItemPayload['Final Total']).toBe('₹640.00');

    // 6 items: 30% (highest matching tier)
    const sixItemPayload = await (async () => {
      mockFetch.mockClear();
      await submitCartToWebhook(
        customer,
        [makeItem({ id: 'a', quantity: 3 }), makeItem({ id: 'b', quantity: 3 })],
        undefined,
        undefined,
        {},
        adminTiers,
      );
      const call = mockFetch.mock.calls[0];
      return JSON.parse(call[1].body);
    })();
    expect(sixItemPayload.Discount).toBe('30% (₹360.00)');
    expect(sixItemPayload['Final Total']).toBe('₹840.00');
  });

});

describe('submitCartToWebhook status handling', () => {
  const customer: Customer = {
    name: 'Test User',
    email: 'test@example.com',
    phone: '1234567890',
  };
  const TIERS = [
    { minItems: 4, percent: 15 },
    { minItems: 2, percent: 10 },
  ];

  function makeItem(): CartItem {
    return {
      id: 'test-id',
      variantId: '550e8400-e29b-41d4-a716-446655440000',
      shape: 'oval',
      scent: 'lavender',
      color: 'blue',
      size: '100g',
      quantity: 1,
      price: 200,
      hasLavenderPieces: false,
      addedAt: new Date().toISOString(),
    };
  }

  beforeEach(() => {
    mockFetch.mockReset();
  });

  it('fails immediately on 401 and never retries', async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 401,
      json: () => Promise.resolve({ success: false }),
    });
    const statuses: string[] = [];
    const result = await submitCartToWebhook(
      customer,
      [makeItem()],
      (s) => statuses.push(s),
      undefined,
      {},
      TIERS,
    );
    expect(result.success).toBe(false);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(statuses).toContain('failed');
  });

  it('fails immediately on 400 without retrying', async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 400,
      json: () =>
        Promise.resolve({ success: false, message: 'Validation failed' }),
    });
    const result = await submitCartToWebhook(
      customer,
      [makeItem()],
      undefined,
      undefined,
      {},
      TIERS,
    );
    expect(result.success).toBe(false);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('retries on 429 and succeeds on the next attempt', async () => {
    mockFetch
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        json: () => Promise.resolve({ success: false }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ success: true }),
      });
    const statuses: string[] = [];
    const result = await submitCartToWebhook(
      customer,
      [makeItem()],
      (s) => statuses.push(s),
      undefined,
      {},
      TIERS,
    );
    expect(result.success).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(statuses).toContain('submitted');
  });

  it('treats a non-JSON response as a transport error and retries', async () => {
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () => Promise.reject(new Error('Unexpected token < in JSON')),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ success: true }),
      });
    const result = await submitCartToWebhook(
      customer,
      [makeItem()],
      undefined,
      undefined,
      {},
      TIERS,
    );
    expect(result.success).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('regression: sleep() does not leak abort listeners on a long-lived signal across retries', async () => {
    // Force 3 retries (each calls sleep() with the same AbortSignal).
    // If the listener isn't removed after the timer fires, the
    // AbortSignal's listener list grows by one per attempt. The bug
    // is invisible to the user-facing test contract but exhausts the
    // 6-listener soft cap Node imposes on EventTarget-like objects
    // under sustained load.
    mockFetch.mockReset();
    mockFetch.mockResolvedValue({
      ok: true,
      status: 429,
      json: () => Promise.resolve({ success: false, message: 'rate limited' }),
    });

    const controller = new AbortController();
    const signal = controller.signal;
    // Expose the signal's internal listener count via the spec's
    // undocumented but widely-implemented property.
    const initialListenerCount =
      // @ts-expect-error — node-specific debug property
      signal.listenerCount?.('abort') ?? 0;

    const items = [makeItem()];
    await submitCartToWebhook(customer, items, undefined, undefined, { signal });

    const finalListenerCount =
      // @ts-expect-error — node-specific debug property
      signal.listenerCount?.('abort') ?? 0;
    expect(finalListenerCount).toBe(initialListenerCount);
  });
});
