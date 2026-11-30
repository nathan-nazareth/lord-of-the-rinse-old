import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCatalog } from '../hooks/useCatalog';
import type { CartItem } from '../types/cart';
import CheckoutPage from './CheckoutPage';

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
    size: '100g',
    quantity: 1,
    price: 200,
    hasLavenderPieces: false,
    addedAt: new Date().toISOString(),
    ...overrides,
  };
}

const cart = { items: [makeItem()], totalQuantity: 1 };

function renderPage(overrides: Partial<Parameters<typeof CheckoutPage>[0]> = {}) {
  const props = {
    cart,
    onBack: vi.fn(),
    onSubmit: vi.fn(async () => {}),
    isSubmitting: false,
    ...overrides,
  };
  render(<CheckoutPage {...props} />);
  return props;
}

function fillValidForm(): void {
  fireEvent.change(screen.getByLabelText('Your Name'), { target: { value: 'Jane Doe' } });
  fireEvent.change(screen.getByLabelText('Email Address'), {
    target: { value: 'jane@example.com' },
  });
  fireEvent.change(screen.getByLabelText('Phone Number'), { target: { value: '+1 555 010 9999' } });
}

beforeEach(() => {
  mockedUseCatalog.mockReturnValue({ data: undefined, isLoading: false } as never);
});

describe('CheckoutPage', () => {
  it('goes back to the cart', () => {
    const { onBack } = renderPage();
    fireEvent.click(screen.getByRole('button', { name: /back to cart/i }));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it('blocks the submit and flags every empty field', () => {
    const { onSubmit } = renderPage();
    fireEvent.click(screen.getByRole('button', { name: /submit order/i }));
    expect(screen.getByText('Please enter your name')).toBeTruthy();
    expect(screen.getByText('Please enter a valid email')).toBeTruthy();
    expect(screen.getByText('Please enter a valid phone')).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('rejects a malformed email', () => {
    const { onSubmit } = renderPage();
    fireEvent.change(screen.getByLabelText('Your Name'), { target: { value: 'Jane Doe' } });
    fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'not-an-email' } });
    fireEvent.change(screen.getByLabelText('Phone Number'), {
      target: { value: '+1 555 010 9999' },
    });
    fireEvent.click(screen.getByRole('button', { name: /submit order/i }));
    expect(screen.getByText('Please enter a valid email')).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('submits the customer once the form is valid', async () => {
    const { onSubmit } = renderPage();
    fillValidForm();
    fireEvent.click(screen.getByRole('button', { name: /submit order/i }));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({
        name: 'Jane Doe',
        email: 'jane@example.com',
        phone: '+1 555 010 9999',
      }),
    );
  });

  it('disables the submit button while the order is in flight', () => {
    renderPage({ isSubmitting: true });
    expect(screen.getByRole('button', { name: /processing/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /processing/i }).hasAttribute('disabled')).toBe(true);
  });

  it('shows the server error banner and clears it when the customer types again', () => {
    const onClearError = vi.fn();
    renderPage({ errorMessage: 'The price has changed.', onClearError });
    expect(screen.getByText('The price has changed.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Your Name'), { target: { value: 'J' } });
    expect(onClearError).toHaveBeenCalled();
  });
});
