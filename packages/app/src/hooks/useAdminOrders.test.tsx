import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAdminStore } from '@/stores/useAdminStore';
import type { AdminOrder } from '@/types/admin';

const { fetchWithAuth } = vi.hoisted(() => ({ fetchWithAuth: vi.fn() }));

vi.mock('@/hooks/useAdminCatalog', () => ({ fetchWithAuth }));

const { useAdminOrders, useUpdateOrderStatus, useRetryNotification } = await import(
  './useAdminOrders'
);

function okOrder(partial: Partial<AdminOrder>): AdminOrder {
  return {
    id: 'order-1',
    reference: 'LOR-20261130-0001',
    status: 'new',
    customerName: 'Probe Customer',
    customerEmail: 'probe@example.com',
    total: '11.00',
    createdAt: '2026-11-30T00:00:00.000Z',
    updatedAt: '2026-11-30T00:00:00.000Z',
    ...partial,
  };
}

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
    authToken: 'tok-1',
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

describe('useAdminOrders', () => {
  it('fetches the order list with the bearer token', async () => {
    fetchWithAuth.mockResolvedValueOnce({ orders: [okOrder({})] });
    const { result } = renderHook(() => useAdminOrders(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fetchWithAuth).toHaveBeenCalledWith('/api/orders', {}, 'tok-1');
    expect(result.current.data?.orders).toHaveLength(1);
  });

  it('stays idle without an auth token', async () => {
    useAdminStore.setState({ isAuthenticated: false, authToken: null, tokenExpiresAt: null });
    renderHook(() => useAdminOrders(), { wrapper: wrapper() });
    await act(async () => {});
    expect(fetchWithAuth).not.toHaveBeenCalled();
  });
});

describe('useUpdateOrderStatus', () => {
  it('patches the order status and refreshes the list', async () => {
    fetchWithAuth
      .mockResolvedValueOnce({ orders: [] })
      .mockResolvedValueOnce({ order: okOrder({ status: 'processing' }) });
    const { result } = renderHook(() => useUpdateOrderStatus(), { wrapper: wrapper() });
    await act(async () => {
      await result.current.mutateAsync({ id: 'order-1', status: 'processing' });
    });
    expect(fetchWithAuth).toHaveBeenLastCalledWith(
      '/api/orders/order-1/status',
      { method: 'PATCH', body: JSON.stringify({ status: 'processing' }) },
      'tok-1',
    );
  });
});

describe('useRetryNotification', () => {
  it('posts the retry endpoint for the order', async () => {
    fetchWithAuth.mockResolvedValueOnce({
      notification: { status: 'pending', provider: 'web3forms', attempts: 1 },
    });
    const { result } = renderHook(() => useRetryNotification(), { wrapper: wrapper() });
    await act(async () => {
      await result.current.mutateAsync('order-1');
    });
    expect(fetchWithAuth).toHaveBeenCalledWith(
      '/api/orders/order-1/retry-notification',
      { method: 'POST' },
      'tok-1',
    );
  });
});
