import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCatalog } from '../hooks/useCatalog';
import type { CartItem } from '../types/cart';
import CartPage from './CartPage';

vi.mock('../hooks/useCatalog', () => ({
  useCatalog: vi.fn(),
}));

const mockedUseCatalog = vi.mocked(useCatalog);

function makeItem(overrides: Partial<CartItem> = {}): CartItem {
  return {
    id: 'item-1',
    variantId: '550e8400-e29b-41d4-a716-446655440000',
    shape: 'square',
    scent: 'lavender',
    color: 'white',
    size: '100',
    quantity: 2,
    price: 250,
    hasLavenderPieces: false,
    addedAt: new Date().toISOString(),
    ...overrides,
  };
}

function renderPage(
  overrides: Partial<Parameters<typeof CartPage>[0]> & Record<string, unknown> = {},
) {
  const props = {
    onBackToForm: vi.fn(),
    onCheckout: vi.fn(),
    onClearCart: vi.fn(),
    onDismissOrdered: vi.fn(),
    cart: { items: [makeItem()], totalQuantity: 2 },
    subtotal: 500,
    discountPercentage: 0,
    discountAmount: 0,
    total: 500,
    currency: 'INR',
    ...overrides,
  } as Parameters<typeof CartPage>[0];
  render(<CartPage {...props} />);
  return props;
}

describe('CartPage', () => {
  beforeEach(() => {
    mockedUseCatalog.mockReturnValue({
      data: {
        settings: {
          currency: 'INR',
          discount_tiers: [{ minItems: 2, percent: 20 }],
        },
      } as unknown as ReturnType<typeof useCatalog>['data'],
      isLoading: false,
      error: null,
    } as unknown as ReturnType<typeof useCatalog>);
  });

  it('shows the empty state and returns to the builder', () => {
    const { onBackToForm } = renderPage({ cart: { items: [], totalQuantity: 0 } });
    expect(screen.getByText(/nothing here yet/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /start ordering/i }));
    expect(onBackToForm).toHaveBeenCalledOnce();
  });

  it('lists each item with its quantity', () => {
    renderPage({ cart: { items: [makeItem()], totalQuantity: 2 } });
    expect(screen.getByText(/square · lavender/i)).toBeTruthy();
    expect(screen.getByText(/2 soaps in your order/i)).toBeTruthy();
    expect(screen.getAllByText(/₹\s*500/).length).toBeGreaterThan(1);
  });

  it('shows the discount lines only when a discount applies', () => {
    renderPage();
    expect(screen.getByText(/Bulk Discount Applied/i)).toBeTruthy();
    expect(screen.getByText(/20% off on 2 soaps/i)).toBeTruthy();
    expect(screen.getByText(/Discount \(20%\)/i)).toBeTruthy();
    expect(screen.getByText(/-\s*₹\s*100/)).toBeTruthy();
  });

  it('omits the discount lines when the catalogue grants none', () => {
    mockedUseCatalog.mockReturnValue({
      data: {
        settings: { currency: 'INR', discount_tiers: [] },
      } as unknown as ReturnType<typeof useCatalog>['data'],
      isLoading: false,
      error: null,
    } as unknown as ReturnType<typeof useCatalog>);
    renderPage();
    expect(screen.queryByText(/Bulk Discount Applied/i)).toBeNull();
    expect(screen.queryByText(/Discount \(/i)).toBeNull();
  });

  it('checks out from the plain cart view', () => {
    const { onCheckout, onClearCart, onBackToForm } = renderPage();
    fireEvent.click(screen.getByRole('button', { name: /checkout/i }));
    expect(onCheckout).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: /clear cart/i }));
    expect(onClearCart).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: /add another soap/i }));
    expect(onBackToForm).toHaveBeenCalledOnce();
  });

  it('walks the just-added confirmation into checkout', () => {
    const { onCheckout, onBackToForm } = renderPage({ justAdded: true });
    fireEvent.click(screen.getByRole('button', { name: /proceed to checkout/i }));
    expect(onCheckout).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: /add another soap/i }));
    expect(onBackToForm).toHaveBeenCalledOnce();
  });

  it('reports what was ordered and dismisses back to the builder', () => {
    // justOrdered requires an emptied cart — the parent clears it after ordering.
    const { onDismissOrdered, onBackToForm } = renderPage({
      cart: { items: [], totalQuantity: 0 },
      justOrdered: true,
      orderedTotal: '500.00',
      orderedItemCount: 2,
    });
    expect(screen.getByText(/order placed/i)).toBeTruthy();
    expect(screen.getByText(/2 soaps confirmed/i)).toBeTruthy();
    expect(screen.getByText(/total paid/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /craft more soaps/i }));
    expect(onDismissOrdered).toHaveBeenCalledOnce();
    expect(onBackToForm).toHaveBeenCalledOnce();
  });
});
