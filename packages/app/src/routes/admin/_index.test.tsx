import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAdminStore } from '@/stores/useAdminStore';

vi.mock('@tanstack/react-router', () => ({
  Link: (props: { to: string; children?: React.ReactNode }) => (
    <a href={props.to} data-testid={`link-${props.to}`}>
      {props.children}
    </a>
  ),
  useNavigate: () => vi.fn(),
  createFileRoute: () => (opts: unknown) => ({ options: opts }),
  redirect: (opts: unknown) => {
    throw opts;
  },
}));

import { Route } from './_index';

function renderPage() {
  const Page = Route.options.component as React.ComponentType;
  render(<Page />);
}

beforeEach(() => {
  useAdminStore.setState({
    isAuthenticated: false,
    authToken: null,
    tokenExpiresAt: null,
  });
});

describe('admin index route', () => {
  it('bounces an authenticated visitor to the products page', () => {
    useAdminStore.setState({
      isAuthenticated: true,
      authToken: 'tok',
      tokenExpiresAt: Date.now() + 60_000,
    });
    expect(() => Route.options.beforeLoad?.({} as never)).toThrow();
  });

  it('shows the login form when signed out', () => {
    renderPage();
    expect(screen.getByText('Admin Login')).toBeTruthy();
  });

  it('offers a sign-out control when signed in', () => {
    useAdminStore.setState({
      isAuthenticated: true,
      authToken: 'tok',
      tokenExpiresAt: Date.now() + 60_000,
    });
    renderPage();
    expect(screen.getByRole('button', { name: 'Logout' })).toBeTruthy();
  });

  it('clears the session on sign-out', () => {
    useAdminStore.setState({
      isAuthenticated: true,
      authToken: 'tok',
      tokenExpiresAt: Date.now() + 60_000,
    });
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Logout' }));
    expect(useAdminStore.getState().isAuthenticated).toBe(false);
    expect(useAdminStore.getState().authToken).toBeNull();
  });
});
