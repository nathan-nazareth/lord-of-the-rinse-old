import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCatalog } from './useCatalog';

const catalogPayload = {
  attributes: { scent: [] },
  variants: [],
  discountTiers: [],
};

describe('useCatalog', () => {
  let queryClient: QueryClient;

  const render = () => {
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return renderHook(() => useCatalog(), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      ),
    });
  };

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    queryClient?.clear();
  });

  it('returns the parsed catalog payload', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify(catalogPayload), { status: 200 }),
    );
    const { result } = render();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(catalogPayload);
  });

  it('maps an HTTP failure to a friendly error', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('boom', { status: 500 }));
    const { result } = render();
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toEqual(new Error('Failed to fetch catalog: 500'));
  });

  it('maps invalid JSON to a friendly error', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('<html>', { status: 200 }));
    const { result } = render();
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toEqual(new Error('Catalog response was not valid JSON'));
  });

  it('swallows a cancelled request as an AbortError, not a generic failure', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new DOMException('cancelled', 'AbortError'));
    const { result } = render();
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect((result.current.error as Error).name).toBe('AbortError');
    expect(result.current.error).not.toEqual(new Error('Unable to reach the catalog service'));
  });

  it('maps a network failure to a friendly error', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('fetch failed'));
    const { result } = render();
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toEqual(new Error('Unable to reach the catalog service'));
  });
});
