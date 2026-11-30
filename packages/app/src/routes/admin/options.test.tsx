import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAdminStore } from '@/stores/useAdminStore';

const { useAdminOptions, useUpdateAdminOptions } = vi.hoisted(() => ({
  useAdminOptions: vi.fn(),
  useUpdateAdminOptions: vi.fn(),
}));

vi.mock('@/hooks/useAdminCatalog', () => ({ useAdminOptions, useUpdateAdminOptions }));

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

import { Route } from './options';

const options = {
  minPrice: 5,
  maxPrice: 50,
  minSize: 30,
  maxSize: 500,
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
  vi.mocked(useAdminOptions).mockReturnValue({
    data: options,
    isLoading: false,
  } as unknown as ReturnType<typeof useAdminOptions>);
  vi.mocked(useUpdateAdminOptions).mockReturnValue({ mutate: vi.fn() } as never);
});

describe('admin catalog options page', () => {
  it('hydrates the current option bounds into the fields', () => {
    renderPage();
    expect((screen.getByLabelText('minPrice') as HTMLInputElement).value).toBe('5');
    expect((screen.getByLabelText('maxSize') as HTMLInputElement).value).toBe('500');
  });

  it('submits the parsed bounds through the mutation', () => {
    const mutate = vi.fn();
    vi.mocked(useUpdateAdminOptions).mockReturnValue({ mutate } as never);
    renderPage();
    fireEvent.change(screen.getByLabelText('minPrice'), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({ minPrice: 7, maxPrice: 50, minSize: 30, maxSize: 500 }),
    );
  });

  it('rejects a maxPrice below minPrice instead of saving', () => {
    const mutate = vi.fn();
    vi.mocked(useUpdateAdminOptions).mockReturnValue({ mutate } as never);
    renderPage();
    fireEvent.change(screen.getByLabelText('maxPrice'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(mutate).not.toHaveBeenCalled();
    expect(screen.getByText('maxPrice must be ≥ minPrice')).toBeTruthy();
  });

  it('rejects a maxSize below minSize instead of saving', () => {
    const mutate = vi.fn();
    vi.mocked(useUpdateAdminOptions).mockReturnValue({ mutate } as never);
    renderPage();
    fireEvent.change(screen.getByLabelText('maxSize'), { target: { value: '29' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(mutate).not.toHaveBeenCalled();
    expect(screen.getByText('maxSize must be ≥ minSize')).toBeTruthy();
  });
});
