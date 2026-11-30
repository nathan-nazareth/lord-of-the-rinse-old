import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAdminStore } from '@/stores/useAdminStore';

const { useUpdateDiscountTiers, useResetDiscountTiers } = vi.hoisted(() => ({
  useUpdateDiscountTiers: vi.fn(),
  useResetDiscountTiers: vi.fn(),
}));
const { useCatalog } = vi.hoisted(() => ({ useCatalog: vi.fn() }));

vi.mock('@/hooks/useAdminDiscountTiers', () => ({
  useUpdateDiscountTiers,
  useResetDiscountTiers,
}));
vi.mock('@/hooks/useCatalog', () => ({ useCatalog }));

vi.mock('@tanstack/react-router', () => ({
  Link: (props: { to: string; children?: React.ReactNode }) => (
    <a href={props.to} data-testid={`link-${props.to}`}>
      {props.children}
    </a>
  ),
  createFileRoute: () => (opts: unknown) => ({ options: opts }),
}));

import { Route } from './discounts';

const mutation = (overrides: Record<string, unknown> = {}) => ({
  mutate: vi.fn(),
  isPending: false,
  isError: false,
  isSuccess: false,
  error: null,
  ...overrides,
});

const catalogWith = (tiers: Array<{ minItems: number; percent: number }>) => ({
  data: { settings: { discount_tiers: tiers } },
  isLoading: false,
});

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
  vi.mocked(useCatalog).mockReturnValue(
    catalogWith([{ minItems: 3, percent: 10 }]) as unknown as ReturnType<typeof useCatalog>,
  );
  vi.mocked(useUpdateDiscountTiers).mockReturnValue(mutation() as never);
  vi.mocked(useResetDiscountTiers).mockReturnValue(mutation() as never);
});

describe('admin discounts page', () => {
  it('hydrates the published tiers into the form', () => {
    renderPage();
    const minItems = screen.getByLabelText('Tier 1 minimum items') as HTMLInputElement;
    const percent = screen.getByLabelText('Tier 1 discount percent') as HTMLInputElement;
    expect(minItems.value).toBe('3');
    expect(percent.value).toBe('10');
  });

  it('saves edited tiers through the mutation', () => {
    renderPage();
    fireEvent.change(screen.getByLabelText('Tier 1 minimum items'), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText('Tier 1 discount percent'), { target: { value: '15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save tiers' }));
    const update = vi.mocked(useUpdateDiscountTiers).mock.results[0].value as {
      mutate: (tiers: Array<{ minItems: number; percent: number }>, opts?: unknown) => void;
    };
    expect(update.mutate).toHaveBeenCalledWith([{ minItems: 4, percent: 15 }], expect.anything());
  });

  it('blocks saving invalid tiers and shows the validation error', () => {
    renderPage();
    fireEvent.change(screen.getByLabelText('Tier 1 discount percent'), {
      target: { value: '150' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save tiers' }));
    const update = vi.mocked(useUpdateDiscountTiers).mock.results[0].value as {
      mutate: (...args: unknown[]) => void;
    };
    expect(update.mutate).not.toHaveBeenCalled();
    expect(screen.getByText('Every tier needs a discount between 0 and 100 percent.')).toBeTruthy();
  });

  it('restores platform defaults through the reset mutation', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Restore platform defaults' }));
    const reset = vi.mocked(useResetDiscountTiers).mock.results[0].value as {
      mutate: (...args: unknown[]) => void;
    };
    expect(reset.mutate).toHaveBeenCalled();
  });
});
