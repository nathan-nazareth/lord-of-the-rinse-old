import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAdminStore } from '@/stores/useAdminStore';
import type { AdminOrder } from '@/types/admin';

const { useAdminOrders } = vi.hoisted(() => ({
  useAdminOrders: vi.fn(),
}));

vi.mock('@/hooks/useAdminOrders', () => ({ useAdminOrders }));

const { useCatalog } = vi.hoisted(() => ({ useCatalog: vi.fn() }));

vi.mock('@/hooks/useCatalog', () => ({ useCatalog }));

vi.mock('@tanstack/react-router', () => ({
  Link: (props: { to: string; params?: Record<string, string>; children?: React.ReactNode }) => (
    <a data-testid={`link-${props.to}`} href={props.to.replace('$id', props.params?.id ?? '')}>
      {props.children}
    </a>
  ),
  createFileRoute: () => (opts: unknown) => ({ options: opts }),
  redirect: (opts: unknown) => {
    throw opts;
  },
}));

import { Route } from './orders.index';

const order = (partial: Partial<AdminOrder>): AdminOrder => ({
  id: 'order-1',
  reference: 'LOR-20261130-0001',
  status: 'new',
  customerName: 'Probe Customer',
  customerEmail: 'probe@example.com',
  total: '11.00',
  createdAt: '2026-11-30T00:00:00.000Z',
  updatedAt: '2026-11-30T00:00:00.000Z',
  ...partial,
});

describe('admin orders index route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useCatalog).mockReturnValue({
      data: { settings: { currency: 'USD' } },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useCatalog>);
    useAdminStore.setState({
      isAuthenticated: true,
      authToken: 'tok',
      tokenExpiresAt: Date.now() + 60_000,
    });
  });

  it('redirects unauthenticated visitors', () => {
    useAdminStore.setState({ isAuthenticated: false, authToken: null, tokenExpiresAt: null });
    expect(() => Route.options.beforeLoad?.({} as never)).toThrow();
  });

  it('shows the loading state', () => {
    vi.mocked(useAdminOrders).mockReturnValue({
      data: undefined,
      isLoading: true,
      error: null,
    } as unknown as ReturnType<typeof useAdminOrders>);
    const Page = Route.options.component as React.ComponentType;
    render(<Page />);
    expect(screen.getByText('Loading orders…')).toBeTruthy();
  });

  it('shows the error state', () => {
    vi.mocked(useAdminOrders).mockReturnValue({
      data: undefined,
      isLoading: false,
      error: new Error('denied'),
    } as unknown as ReturnType<typeof useAdminOrders>);
    const Page = Route.options.component as React.ComponentType;
    render(<Page />);
    const banner = screen.getByText(/Failed to load orders:/);
    expect(banner.textContent).toContain('denied');
  });

  it('shows the empty state', () => {
    vi.mocked(useAdminOrders).mockReturnValue({
      data: { orders: [] },
      isLoading: false,
      error: null,
    } as unknown as ReturnType<typeof useAdminOrders>);
    const Page = Route.options.component as React.ComponentType;
    render(<Page />);
    expect(screen.getByText('No orders yet.')).toBeTruthy();
  });

  it('renders the most recent order with its reference, total and detail link', async () => {
    vi.mocked(useAdminOrders).mockReturnValue({
      data: { orders: [order({}), order({ id: 'order-2', reference: 'LOR-20261129-0009' })] },
      isLoading: false,
      error: null,
    } as unknown as ReturnType<typeof useAdminOrders>);
    const Page = Route.options.component as React.ComponentType;
    render(<Page />);
    expect(screen.getByText('2 total')).toBeTruthy();
    expect(screen.getByText('LOR-20261130-0001')).toBeTruthy();
    await waitFor(() => {
      const links = screen.getAllByTestId('link-/admin/orders/$id') as HTMLAnchorElement[];
      expect(links[0].getAttribute('href')).toBe('/admin/orders/order-1');
    });
  });
});
