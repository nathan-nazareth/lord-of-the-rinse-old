import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAdminStore } from '@/stores/useAdminStore';

const { fetchWithAuth } = vi.hoisted(() => ({ fetchWithAuth: vi.fn() }));

vi.mock('@/hooks/useAdminCatalog', () => ({ fetchWithAuth }));

const { useUpdateDiscountTiers } = await import('./useAdminDiscountTiers');

const tiers = [{ minItems: 3, percent: 10 }];

function wrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  fetchWithAuth.mockReset();
  useAdminStore.setState({
    isAuthenticated: true,
    authToken: 'tok-2',
    tokenExpiresAt: Date.now() + 60_000,
  });
});

afterEach(() => {
  useAdminStore.setState({
    isAuthenticated: false,
    authToken: null,
    tokenExpiresAt: null,
  });
});

describe('useUpdateDiscountTiers', () => {
  it('puts the tiers as the discount_tiers setting with the bearer token', async () => {
    fetchWithAuth.mockResolvedValueOnce({ key: 'discount_tiers', value: JSON.stringify(tiers) });
    const { result } = renderHook(() => useUpdateDiscountTiers(), { wrapper: wrapper() });
    await act(async () => {
      await result.current.mutateAsync(tiers);
    });
    expect(fetchWithAuth).toHaveBeenCalledWith(
      '/api/admin/settings',
      {
        method: 'PUT',
        body: JSON.stringify({ key: 'discount_tiers', value: JSON.stringify(tiers) }),
      },
      'tok-2',
    );
  });

  it('surfaces the API error to the mutation', async () => {
    fetchWithAuth.mockRejectedValueOnce(new Error('settings too large'));
    const { result } = renderHook(() => useUpdateDiscountTiers(), { wrapper: wrapper() });
    await act(async () => {
      await expect(result.current.mutateAsync(tiers)).rejects.toThrow('settings too large');
    });
    // The rejection resolves before React commits the mutation state; wait
    // for the commit instead of asserting a moment that may not have flushed.
    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});
