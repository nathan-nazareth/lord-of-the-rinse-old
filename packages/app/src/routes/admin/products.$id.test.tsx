import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAdminStore } from '@/stores/useAdminStore';

const { useAdminProducts } = vi.hoisted(() => ({ useAdminProducts: vi.fn() }));

vi.mock('@/hooks/useAdminCatalog', () => ({ useAdminProducts }));

vi.mock('@tanstack/react-router', () => ({
  Link: (props: { to: string; children?: React.ReactNode }) => (
    <a href={props.to} data-testid={`link-${props.to}`}>
      {props.children}
    </a>
  ),
  createFileRoute: () => (opts: unknown) => ({ options: opts }),
  useParams: () => ({ id: 'prod-1' }),
  redirect: (opts: unknown) => {
    throw opts;
  },
}));

import { Route } from './products.$id';

const product = {
  id: 'prod-1',
  name: 'Oval Lemongrass',
  shape: 'oval',
  scent: 'lemongrass',
  color: 'green',
  weight: 50,
  price: 11,
};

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
});

describe('admin product detail route', () => {
  it('redirects unauthenticated visitors', () => {
    useAdminStore.setState({ isAuthenticated: false, authToken: null, tokenExpiresAt: null });
    expect(() => Route.options.beforeLoad?.({} as never)).toThrow();
  });

  it('shows the loading state', () => {
    vi.mocked(useAdminProducts).mockReturnValue({
      data: undefined,
      isLoading: true,
    } as unknown as ReturnType<typeof useAdminProducts>);
    renderPage();
    expect(screen.getByText('Loading…')).toBeTruthy();
  });

  it('shows the not-found state for an unknown id', () => {
    vi.mocked(useAdminProducts).mockReturnValue({
      data: [],
      isLoading: false,
    } as unknown as ReturnType<typeof useAdminProducts>);
    renderPage();
    expect(screen.getByText('Product not found')).toBeTruthy();
  });

  it('renders the product attributes', () => {
    vi.mocked(useAdminProducts).mockReturnValue({
      data: [product],
      isLoading: false,
    } as unknown as ReturnType<typeof useAdminProducts>);
    renderPage();
    expect(screen.getByText('Oval Lemongrass')).toBeTruthy();
    expect(screen.getByText('oval')).toBeTruthy();
    expect(screen.getByText('lemongrass')).toBeTruthy();
    expect(screen.getByText('50g')).toBeTruthy();
    expect(screen.getByText('₹11')).toBeTruthy();
  });
});
