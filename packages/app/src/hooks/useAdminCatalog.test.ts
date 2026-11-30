import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAdminStore } from '@/stores/useAdminStore';
import { fetchWithAuth } from './useAdminCatalog';

function okResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), { status: 200, ...init });
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('fetchWithAuth', () => {
  it('sends JSON content type and the bearer token', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => okResponse({ ok: 1 })),
    );
    await fetchWithAuth('/api/admin/products', {}, 'tok-123');
    const init = vi.mocked(fetch).mock.calls[0]?.[1];
    const headers = new Headers(init?.headers);
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(headers.get('Authorization')).toBe('Bearer tok-123');
  });

  it('does not override a caller-supplied content type', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => okResponse({ ok: 1 })),
    );
    await fetchWithAuth('/api/admin/products', { headers: { 'Content-Type': 'text/csv' } }, null);
    const init = vi.mocked(fetch).mock.calls[0]?.[1];
    expect(new Headers(init?.headers).get('Content-Type')).toBe('text/csv');
  });

  it('returns the parsed JSON body on success', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => okResponse([{ id: 1 }])),
    );
    await expect(fetchWithAuth<unknown[]>('/x')).resolves.toEqual([{ id: 1 }]);
  });

  it('returns undefined for a 204 response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 204 })),
    );
    await expect(fetchWithAuth('/x')).resolves.toBeUndefined();
  });

  it('surfaces the structured server error message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response(JSON.stringify({ error: 'Name is required' }), { status: 422 }),
      ),
    );
    await expect(fetchWithAuth('/x')).rejects.toThrow('Name is required');
  });

  it('falls back to the status code for a huge error body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response(JSON.stringify({ error: 'x'.repeat(10_000) }), { status: 500 }),
      ),
    );
    await expect(fetchWithAuth('/x')).rejects.toThrow('HTTP 500');
  });

  it('falls back to the status code for a non-JSON error body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<html>oops</html>', { status: 502 })),
    );
    await expect(fetchWithAuth('/x')).rejects.toThrow('HTTP 502');
  });

  it('clears the admin session on a 401', async () => {
    useAdminStore.setState({ isAuthenticated: true, authToken: 'stale-token' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"error":"expired"}', { status: 401 })),
    );
    await expect(fetchWithAuth('/x', {}, 'stale-token')).rejects.toThrow('expired');
    expect(useAdminStore.getState().isAuthenticated).toBe(false);
    expect(useAdminStore.getState().authToken).toBeNull();
  });

  it('reports cancellation when the caller aborts the request', async () => {
    const controller = new AbortController();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            controller.signal.addEventListener('abort', () =>
              reject(new DOMException('The operation was aborted.', 'AbortError')),
            );
            init?.signal?.addEventListener('abort', () => controller.abort());
          }),
      ),
    );
    const pending = fetchWithAuth('/x', { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toThrow('Request was cancelled');
  });

  it('rejects with a timeout message when the server hangs', async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal(
        'fetch',
        vi.fn(
          (_url: string, init?: RequestInit) =>
            new Promise((_resolve, reject) => {
              init?.signal?.addEventListener('abort', () =>
                reject(new DOMException('The operation was aborted.', 'AbortError')),
              );
            }),
        ),
      );
      const pending = fetchWithAuth('/x');
      vi.advanceTimersByTimeAsync(15_000);
      await expect(pending).rejects.toThrow('Request timed out after 15000ms');
    } finally {
      vi.useRealTimers();
    }
  });

  it('wraps network failures as network errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      }),
    );
    await expect(fetchWithAuth('/x')).rejects.toThrow('Network error: fetch failed');
  });
});
