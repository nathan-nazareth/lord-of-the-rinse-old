import type React from 'react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useCatalog } from '../../hooks/useCatalog';
import { submitCartToWebhook } from '../../services/webhook';
import { detectAndClearLegacyCart, useCartStore } from '../../stores/useCartStore';
import { useFormStore } from '../../stores/useFormStore';
import type { CartItem } from '../../types/cart';
import type { DiscountTier } from '../../types/catalog';
import type { Customer } from '../../types/webhook';
import { formatMoney } from '../../utils/currency';
import { calculateDiscount } from '../../utils/pricing';

const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');

export interface CheckoutResult {
  /** The order reference when the order was placed. */
  reference?: string;
  /** What the server charged for the order. */
  total?: string;
  /** Why the order was not placed, in words the customer can act on. */
  error?: string;
}

interface HomeContextValue {
  cart: { items: CartItem[]; totalQuantity: number };
  formSectionRef: React.RefObject<HTMLDivElement | null>;
  handleAddToCart: (
    shape: string,
    scent: string,
    price: number,
    color: string,
    quantity: string,
    size: string,
    hasLavenderPieces: boolean,
    variantId?: string,
  ) => void;
  handleCheckout: (customer: Customer) => Promise<CheckoutResult>;
  handleDismissOrdered: () => void;
  isSubmitting: boolean;
  justOrdered: boolean;
  confirmationItemCount: number;
  lastOrderReference: string;
  /** What the last order was charged, as a plain amount. */
  lastOrderTotal?: string;
  removeItem: (itemId: string) => void;
  updateQuantity: (itemId: string, quantity: number) => void;
  clearCart: () => void;
  legacyCartCleared: boolean;
  dismissLegacyToast: () => void;
  cartFullNotice: boolean;
  dismissCartFullNotice: () => void;
}

const HomeContext = createContext<HomeContextValue | null>(null);

export function useHomeContext(): HomeContextValue {
  const ctx = useContext(HomeContext);
  if (!ctx) throw new Error('useHomeContext must be used within HomeProvider');
  return ctx;
}

export function HomeProvider({ children }: { children: React.ReactNode }) {
  const formSectionRef = useRef<HTMLDivElement>(null);
  const items = useCartStore((s) => s.items);
  const totalQuantity = useCartStore((s) => s.totalQuantity);
  const cart = useMemo(() => ({ items, totalQuantity }), [items, totalQuantity]);
  const addItem = useCartStore((s) => s.addItem);
  const removeItem = useCartStore((s) => s.removeItem);
  const updateQuantity = useCartStore((s) => s.updateQuantity);
  const clearCart = useCartStore((s) => s.clearCart);
  const clearFormState = useFormStore((s) => s.clear);
  // Read the catalog's discount tiers once per render so the Web3Forms
  // fallback email matches the totals the customer saw on the cart page
  // (admin-configured tiers, not the hardcoded defaults).
  const { data: catalog, refetch: refetchCatalog } = useCatalog();
  const discountTiers: DiscountTier[] | undefined = catalog?.settings?.discount_tiers;
  const currency = catalog?.settings?.currency;
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmationItemCount, setConfirmationItemCount] = useState(0);
  const [lastOrderReference, setLastOrderReference] = useState('');
  const [lastOrderTotal, setLastOrderTotal] = useState<string | undefined>(undefined);
  const [justOrdered, setJustOrdered] = useState(false);
  const [legacyCartCleared, setLegacyCartCleared] = useState(false);
  const [cartFullNotice, setCartFullNotice] = useState(false);

  // AbortController for in-flight checkout so the request is cancelled on
  // unmount or when the user navigates away mid-submission.
  const inFlightController = useRef<AbortController | null>(null);
  // Track deferred-scroll timers so they can be cleared on unmount instead
  // of running against a detached ref.
  const scrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    // detectAndClearLegacyCart() is itself a no-op when there's nothing
    // legacy in localStorage, so the localStorage round-trip is cheap
    // and we don't gate the call on cart contents (which race with
    // persist rehydration on first mount).
    const cleared = detectAndClearLegacyCart();
    if (cleared) {
      setLegacyCartCleared(true);
    }
  }, []);

  // Cancel any pending checkout on unmount and clear any pending scroll timer.
  useEffect(() => {
    return () => {
      inFlightController.current?.abort();
      inFlightController.current = null;
      if (scrollTimeoutRef.current) {
        clearTimeout(scrollTimeoutRef.current);
        scrollTimeoutRef.current = null;
      }
    };
  }, []);

  const dismissLegacyToast = useCallback(() => {
    setLegacyCartCleared(false);
  }, []);

  const dismissCartFullNotice = useCallback(() => {
    setCartFullNotice(false);
  }, []);

  const handleAddToCart = useCallback(
    (
      shape: string,
      scent: string,
      price: number,
      color: string,
      quantity: string,
      size: string,
      hasLavenderPieces: boolean,
      variantId?: string,
    ) => {
      const success = addItem(
        shape,
        scent,
        price,
        color,
        quantity,
        size,
        hasLavenderPieces,
        variantId,
      );
      if (success) {
        setCartFullNotice(false);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        // Tell the form why the click did nothing.
        setCartFullNotice(true);
      }
    },
    [addItem],
  );

  const handleCheckout = useCallback(
    async (customer: Customer): Promise<CheckoutResult> => {
      // Cancel any previous in-flight request before starting a new one.
      inFlightController.current?.abort();
      const controller = new AbortController();
      inFlightController.current = controller;

      setIsSubmitting(true);
      // Read the latest cart snapshot inside the callback so this handler
      // is stable across renders and doesn't re-create downstream handlers.
      const { items, totalQuantity } = useCartStore.getState();
      const releaseController = () => {
        if (inFlightController.current === controller) {
          inFlightController.current = null;
        }
        setIsSubmitting(false);
      };
      const finalizeSuccess = (ref: string, total?: string): CheckoutResult => {
        setConfirmationItemCount(totalQuantity);
        setLastOrderReference(ref);
        setLastOrderTotal(total);
        setJustOrdered(true);
        clearCart();
        clearFormState();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        releaseController();
        return { reference: ref, total };
      };

      const fail = (error?: string): CheckoutResult => {
        releaseController();
        return { error };
      };

      try {
        const checkoutItems = items.map((item) => ({
          variantId: item.variantId,
          displayName: `${item.scent} (${item.shape}, ${item.color}, ${item.size}g${item.hasLavenderPieces ? ', lavender pieces' : ''})`,
          quantity: item.quantity,
          unitPrice: item.price.toFixed(2),
        }));

        const rawSubtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
        const subtotal = Number.isFinite(rawSubtotal) ? rawSubtotal : 0;
        const { total } = calculateDiscount(subtotal, totalQuantity, discountTiers);

        const response = await fetch(`${API_BASE}/api/checkout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            customerName: customer.name,
            customerEmail: customer.email,
            customerPhone: customer.phone,
            // The server compares this against its own total and refuses the
            // order (409) when they differ, so a price edit between the
            // customer's catalog load and this checkout is never charged
            // silently.
            quotedTotal: total.toFixed(2),
            items: checkoutItems,
          }),
          signal: controller.signal,
        });

        if (response.ok) {
          let data: { reference?: string; order?: { total?: string } } = {};
          try {
            data = (await response.json()) as { reference?: string; order?: { total?: string } };
          } catch (err) {
            console.error('[Checkout] Server returned a non-JSON success response', err);
            return fail();
          }
          if (!data.reference) {
            console.error('[Checkout] Server response missing reference');
            return fail();
          }
          return finalizeSuccess(data.reference, data.order?.total);
        }

        if (response.status >= 400 && response.status < 500) {
          console.error(
            `[Checkout] API client error ${response.status}, not falling back to Web3Forms`,
          );
          if (response.status === 409) {
            // The server's total differs from the one the customer confirmed:
            // an admin changed prices or discount tiers in between. Refresh
            // the catalog so the page shows the new total, then let the
            // customer confirm it.
            const body = (await response.json().catch(() => ({}))) as {
              error?: string;
              total?: string;
            };
            void refetchCatalog();
            const newTotal =
              typeof body.total === 'string' ? formatMoney(Number(body.total), currency) : null;
            return fail(
              newTotal
                ? `${body.error ?? 'The price has changed.'} The new total is ${newTotal}.`
                : (body.error ??
                    'The price has changed. Please review the new total and try again.'),
            );
          }
          return fail();
        }

        console.warn(`[Checkout] API server error ${response.status}, falling back to Web3Forms`);
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return fail();
        }
        console.warn('[Checkout] API error, falling back to Web3Forms:', err);
      }

      try {
        const result = await submitCartToWebhook(
          customer,
          items,
          undefined,
          undefined,
          { signal: controller.signal },
          discountTiers,
          currency,
        );
        if (result.success) {
          const ref = `LTR-${result.orderId.slice(0, 8).toUpperCase()}`;
          return finalizeSuccess(ref);
        }
        console.error('[Checkout] Web3Forms submission did not succeed');
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return fail();
        console.error('Order submission error:', err);
      }
      // Single point of release. Previously the `finally` block also
      // nulled `inFlightController.current`, which made the
      // `releaseController()` inside `fail()` a no-op and left the
      // release logic split across two paths (easy to break in a
      // refactor). One call site keeps the invariant in one place.
      releaseController();
      return { error: 'Failed to place order. Please try again.' };
    },
    [clearCart, clearFormState, discountTiers, currency, refetchCatalog],
  );

  const handleDismissOrdered = useCallback(() => {
    setJustOrdered(false);
  }, []);

  return (
    <HomeContext.Provider
      value={{
        cart,
        formSectionRef,
        handleAddToCart,
        handleCheckout,
        handleDismissOrdered,
        isSubmitting,
        justOrdered,
        confirmationItemCount,
        lastOrderReference,
        lastOrderTotal,
        removeItem,
        updateQuantity,
        clearCart,
        legacyCartCleared,
        dismissLegacyToast,
        cartFullNotice,
        dismissCartFullNotice,
      }}
    >
      {children}
    </HomeContext.Provider>
  );
}
