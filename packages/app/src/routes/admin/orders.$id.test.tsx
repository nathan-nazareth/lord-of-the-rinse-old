import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminOrderDetail } from '@/hooks/useAdminOrders';
import { useAdminStore } from '@/stores/useAdminStore';
import type { AdminOrderStatus } from '@/types/admin';

const { useAdminOrder, useRetryNotification, useUpdateOrderStatus } = vi.hoisted(() => ({
  useAdminOrder: vi.fn(),
  useRetryNotification: vi.fn(),
  useUpdateOrderStatus: vi.fn(),
}));

vi.mock('@/hooks/useAdminOrders', () => ({
  useAdminOrder,
  useRetryNotification,
  useUpdateOrderStatus,
}));

const { useCatalog } = vi.hoisted(() => ({ useCatalog: vi.fn() }));

vi.mock('@/hooks/useCatalog', () => ({ useCatalog }));

vi.mock('@tanstack/react-router', () => ({
  Link: (props: { to: string; children?: React.ReactNode }) => (
    <a href={props.to} data-testid={`link-${props.to}`}>
      {props.children}
    </a>
  ),
  createFileRoute: () => (opts: unknown) => ({
    options: opts,
    useParams: () => ({ id: 'order-1' }),
  }),
  useParams: () => ({ id: 'order-1' }),
  redirect: (opts: unknown) => {
    throw opts;
  },
}));

import { Route } from './orders.$id';

const detail = (overrides: Partial<AdminOrderDetail> = {}): AdminOrderDetail =>
  ({
    order: {
      id: 'order-1',
      reference: 'LOR-20261130-0001',
      status: 'new',
      customerName: 'Probe Customer',
      customerEmail: 'probe@example.com',
      customerPhone: null,
      total: '11.00',
      createdAt: '2026-11-30T00:00:00.000Z',
      updatedAt: '2026-11-30T00:00:00.000Z',
    },
    lines: [
      {
        id: 'line-1',
        orderId: 'order-1',
        variantId: 'variant-1',
        displayName: 'Oval with Dip Lemongrass 50g',
        quantity: 1,
        unitPrice: '11.00',
        allocatedFromStock: 1,
        quantityToProduce: 0,
        createdAt: '2026-11-30T00:00:00.000Z',
      },
    ],
    notifications: [],
    allowedTransitions: ['processing', 'cancelled'] as AdminOrderStatus[],
    ...overrides,
  }) as AdminOrderDetail;

function renderPage() {
  const Page = Route.options.component as React.ComponentType;
  render(<Page />);
}

beforeEach(() => {
  vi.clearAllMocks();
  useAdminStore.setState({
    isAuthenticated: true,
    authToken: 'tok',
    tokenExpiresAt: Date.now() + 60_000,
  });
  vi.mocked(useCatalog).mockReturnValue({
    data: { settings: { currency: 'USD' } },
    isLoading: false,
  } as unknown as ReturnType<typeof useCatalog>);
  vi.mocked(useUpdateOrderStatus).mockReturnValue({
    mutate: vi.fn(),
    isPending: false,
  } as never);
  vi.mocked(useRetryNotification).mockReturnValue({
    mutate: vi.fn(),
    isPending: false,
  } as never);
});

describe('admin order detail route', () => {
  it('redirects unauthenticated visitors', () => {
    useAdminStore.setState({ isAuthenticated: false, authToken: null, tokenExpiresAt: null });
    expect(() => Route.options.beforeLoad?.({ params: { id: 'order-1' } } as never)).toThrow();
  });

  it('shows the loading state', () => {
    vi.mocked(useAdminOrder).mockReturnValue({
      data: undefined,
      isLoading: true,
      error: null,
    } as unknown as ReturnType<typeof useAdminOrder>);
    renderPage();
    expect(screen.getByText('Loading order…')).toBeTruthy();
  });

  it('shows the error state', () => {
    vi.mocked(useAdminOrder).mockReturnValue({
      data: undefined,
      isLoading: false,
      error: new Error('boom'),
    } as unknown as ReturnType<typeof useAdminOrder>);
    renderPage();
    expect(screen.getByText(/Failed to load order/)).toBeTruthy();
  });

  it('renders the reference, customer, total and order lines', () => {
    vi.mocked(useAdminOrder).mockReturnValue({
      data: detail(),
      isLoading: false,
      error: null,
    } as unknown as ReturnType<typeof useAdminOrder>);
    renderPage();
    expect(screen.getByText('LOR-20261130-0001')).toBeTruthy();
    expect(screen.getByText('Probe Customer')).toBeTruthy();
    expect(screen.getAllByText('$11.00').length).toBeGreaterThan(0);
    expect(screen.getByText(/Oval with Dip Lemongrass 50g/)).toBeTruthy();
  });

  it('offers only the allowed status transitions', () => {
    vi.mocked(useAdminOrder).mockReturnValue({
      data: detail(),
      isLoading: false,
      error: null,
    } as unknown as ReturnType<typeof useAdminOrder>);
    renderPage();
    expect(screen.getByRole('button', { name: 'Start processing' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel order' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Mark fulfilled' })).toBeNull();
  });

  it('moves the status through the mutation', () => {
    const mutate = vi.fn();
    vi.mocked(useAdminOrder).mockReturnValue({
      data: detail(),
      isLoading: false,
      error: null,
    } as unknown as ReturnType<typeof useAdminOrder>);
    vi.mocked(useUpdateOrderStatus).mockReturnValue({ mutate, isPending: false } as never);
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Start processing' }));
    expect(mutate).toHaveBeenCalledWith({ id: 'order-1', status: 'processing' });
  });

  it('retries a failed notification', () => {
    const retry = vi.fn();
    vi.mocked(useAdminOrder).mockReturnValue({
      data: detail({
        notifications: [
          {
            id: 'n-1',
            orderId: 'order-1',
            provider: 'web3forms',
            status: 'failed',
            attempts: 2,
            lastError: 'upstream 500',
            createdAt: '2026-11-30T00:00:00.000Z',
            updatedAt: '2026-11-30T00:00:00.000Z',
          },
        ],
      }),
      isLoading: false,
      error: null,
    } as unknown as ReturnType<typeof useAdminOrder>);
    vi.mocked(useRetryNotification).mockReturnValue({ mutate: retry, isPending: false } as never);
    renderPage();
    expect(screen.getByText('failed')).toBeTruthy();
    expect(screen.getByText(/upstream 500/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry notification' }));
    expect(retry).toHaveBeenCalledWith('order-1');
  });
});
