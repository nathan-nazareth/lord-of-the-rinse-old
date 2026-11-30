import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAdminStore } from '@/stores/useAdminStore';

const { useAdminProducts, useDeleteProduct } = vi.hoisted(() => ({
  useAdminProducts: vi.fn(),
  useDeleteProduct: vi.fn(),
}));

vi.mock('@/hooks/useAdminCatalog', () => ({ useAdminProducts, useDeleteProduct }));

vi.mock('@tanstack/react-router', () => ({
  Link: (props: { to: string; children?: React.ReactNode }) => (
    <a href={props.to} data-testid={`link-${props.to}`}>
      {props.children}
    </a>
  ),
  createFileRoute: () => (opts: unknown) => ({ options: opts }),
  redirect: (opts: unknown) => {
    throw opts;
  },
}));

import { Route } from './products.index';

const product = (
  partial: Partial<{ id: string; name: string; shape: string; scent: string; color: string }>,
) => ({
  id: 'prod-1',
  name: 'Oval Lemongrass',
  shape: 'oval',
  scent: 'lemongrass',
  color: 'green',
  ...partial,
});

const deleteMutation = (overrides: Partial<Record<string, unknown>> = {}) => ({
  mutate: vi.fn(),
  isPending: false,
  isError: false,
  error: null,
  ...overrides,
});

describe('admin products index route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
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
    vi.mocked(useAdminProducts).mockReturnValue({
      data: undefined,
      isLoading: true,
      error: null,
    } as unknown as ReturnType<typeof useAdminProducts>);
    vi.mocked(useDeleteProduct).mockReturnValue(deleteMutation() as never);
    const Page = Route.options.component as React.ComponentType;
    render(<Page />);
    expect(screen.getByText('Loading products…')).toBeTruthy();
  });

  it('shows the error state', () => {
    vi.mocked(useAdminProducts).mockReturnValue({
      data: undefined,
      isLoading: false,
      error: new Error('denied'),
    } as unknown as ReturnType<typeof useAdminProducts>);
    vi.mocked(useDeleteProduct).mockReturnValue(deleteMutation() as never);
    const Page = Route.options.component as React.ComponentType;
    render(<Page />);
    expect(screen.getByText('Failed to load products')).toBeTruthy();
  });

  it('lists each product and deletes it on click', async () => {
    const mutate = vi.fn();
    vi.mocked(useAdminProducts).mockReturnValue({
      data: [
        product({}),
        product({
          id: 'prod-2',
          name: 'Round Lavender',
          shape: 'round',
          scent: 'lavender',
          color: 'purple',
        }),
      ],
      isLoading: false,
      error: null,
    } as unknown as ReturnType<typeof useAdminProducts>);
    vi.mocked(useDeleteProduct).mockReturnValue(deleteMutation({ mutate }) as never);
    const Page = Route.options.component as React.ComponentType;
    render(<Page />);

    expect(screen.getByText(/Oval Lemongrass — oval \/ lemongrass \/ green/)).toBeTruthy();
    expect(screen.getByText(/Round Lavender — round \/ lavender \/ purple/)).toBeTruthy();

    const buttons = screen.getAllByRole('button', { name: 'Delete' });
    fireEvent.click(buttons[0]);
    expect(mutate).toHaveBeenCalledWith('prod-1');
  });

  it('surfaces a delete failure', () => {
    vi.mocked(useAdminProducts).mockReturnValue({
      data: [product({})],
      isLoading: false,
      error: null,
    } as unknown as ReturnType<typeof useAdminProducts>);
    vi.mocked(useDeleteProduct).mockReturnValue(
      deleteMutation({
        isError: true,
        error: new Error('foreign key constraint'),
      }) as never,
    );
    const Page = Route.options.component as React.ComponentType;
    render(<Page />);
    const banner = screen.getByText(/Failed to delete product:/);
    expect(banner.textContent).toContain('foreign key constraint');
  });
});
