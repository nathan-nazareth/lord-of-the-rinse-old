import {
  IconCheck,
  IconLoader2,
  IconMail,
  IconPhone,
  IconSend,
  IconShoppingCart,
  IconSparkles,
  IconTrash,
  IconUser,
} from '@tabler/icons-react';
import React, { useState } from 'react';
import { useCatalog } from '../hooks/useCatalog';
import { submitCartToWebhook } from '../services/webhook';
import { useRateLimitStore } from '../stores/useRateLimitStore';
import type { CartItem as CartItemType } from '../types/cart';
import type { DiscountTier } from '../types/catalog';
import type { Customer } from '../types/webhook';
import { formatMoney } from '../utils/currency';
import { calculateDiscount } from '../utils/pricing';
import { validateEmail, validateName, validatePhone } from '../utils/validators';

const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');

interface CartProps {
  cart: {
    items: CartItemType[];
    totalQuantity: number;
  };
  isOpen: boolean;
  onClose: () => void;
  onRemoveItem: (id: string) => void;
  onClearCart: () => void;
  onUpdateQuantity?: (id: string, quantity: number) => void;
}

const CheckoutForm: React.FC<{
  onSubmit: (customer: Customer) => Promise<void>;
  onCancel: () => void;
  isSubmitting: boolean;
  errorMessage?: string | null;
}> = ({ onSubmit, onCancel, isSubmitting, errorMessage }) => {
  const [formData, setFormData] = useState({ name: '', email: '', phone: '' });
  const [errors, setErrors] = useState<{ name?: string; email?: string; phone?: string }>({});

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const newErrors: { name?: string; email?: string; phone?: string } = {};
    if (!validateName(formData.name))
      newErrors.name = 'Please enter your name (at least 2 characters)';
    if (!validateEmail(formData.email)) newErrors.email = 'Please enter a valid email address';
    if (!validatePhone(formData.phone)) newErrors.phone = 'Please enter a valid phone number';
    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }
    await onSubmit({ name: formData.name, email: formData.email, phone: formData.phone });
  };

  return (
    <div className="p-6 space-y-5">
      <div>
        <p className="overline mb-1">Checkout</p>
        <h3 className="font-display text-xl font-semibold text-ink-700">Your details</h3>
      </div>
      {errorMessage && (
        <div
          className="p-4 bg-red-50 border border-red-200 rounded-xl text-red-600 text-sm flex items-start gap-2"
          role="alert"
        >
          <span className="text-red-500 mt-0.5">!</span>
          <span>{errorMessage}</span>
        </div>
      )}
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div>
          <label
            htmlFor="sidebar-name"
            className="flex items-center gap-2 text-sm text-ink-500 mb-1.5 font-medium"
          >
            <IconUser className="w-4 h-4" />
            Full Name
          </label>
          <input
            id="sidebar-name"
            type="text"
            value={formData.name}
            onChange={(e) => setFormData((p) => ({ ...p, name: e.target.value }))}
            onFocus={() => setErrors((p) => ({ ...p, name: undefined }))}
            placeholder="Your full name"
            className={`input-apothecary ${errors.name ? 'border-red-400' : ''}`}
            disabled={isSubmitting}
            autoComplete="name"
          />
          {errors.name && <p className="text-red-500 text-xs mt-1">{errors.name}</p>}
        </div>
        <div>
          <label
            htmlFor="sidebar-email"
            className="flex items-center gap-2 text-sm text-ink-500 mb-1.5 font-medium"
          >
            <IconMail className="w-4 h-4" />
            Email Address
          </label>
          <input
            id="sidebar-email"
            type="email"
            value={formData.email}
            onChange={(e) => setFormData((p) => ({ ...p, email: e.target.value }))}
            onFocus={() => setErrors((p) => ({ ...p, email: undefined }))}
            placeholder="you@example.com"
            className={`input-apothecary ${errors.email ? 'border-red-400' : ''}`}
            disabled={isSubmitting}
            autoComplete="email"
          />
          {errors.email && <p className="text-red-500 text-xs mt-1">{errors.email}</p>}
        </div>
        <div>
          <label
            htmlFor="sidebar-phone"
            className="flex items-center gap-2 text-sm text-ink-500 mb-1.5 font-medium"
          >
            <IconPhone className="w-4 h-4" />
            Phone Number
          </label>
          <input
            id="sidebar-phone"
            type="tel"
            value={formData.phone}
            onChange={(e) => setFormData((p) => ({ ...p, phone: e.target.value }))}
            onFocus={() => setErrors((p) => ({ ...p, phone: undefined }))}
            placeholder="(555) 123-4567"
            className={`input-apothecary ${errors.phone ? 'border-red-400' : ''}`}
            disabled={isSubmitting}
            autoComplete="tel"
          />
          {errors.phone && <p className="text-red-500 text-xs mt-1">{errors.phone}</p>}
        </div>
        <div className="flex gap-3 pt-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="btn-apothecary btn-secondary flex-1 text-sm py-3"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="btn-apothecary btn-primary flex-1 text-sm py-3"
          >
            {isSubmitting ? (
              <>
                <IconLoader2 className="w-4 h-4 animate-spin" />
                Sending
              </>
            ) : (
              <>
                <IconSend className="w-4 h-4" />
                Submit
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};

const OrderConfirmation: React.FC<{
  itemCount: number;
  /** What the server charged, as a plain amount. */
  total?: string;
  currency?: string;
  onContinue: () => void;
}> = ({ itemCount, total, currency, onContinue }) => (
  <div className="p-8 text-center space-y-5">
    <div className="w-16 h-16 bg-botanical-100 rounded-full flex items-center justify-center mx-auto">
      <IconCheck className="w-8 h-8 text-botanical-600" />
    </div>
    <div>
      <h3 className="font-display text-2xl font-semibold text-ink-700 mb-2">Order placed!</h3>
      <p className="text-ink-400 text-sm mb-1">Thank you for your order</p>
      <p className="text-ink-600 font-medium">
        {itemCount} soap{itemCount > 1 ? 's' : ''} confirmed
      </p>
      {total !== undefined && (
        <p className="text-ink-700 font-display font-semibold mt-1">
          Total paid: {formatMoney(Number(total), currency)}
        </p>
      )}
    </div>
    <button type="button" onClick={onContinue} className="btn-apothecary btn-primary btn-full">
      Continue Shopping
    </button>
  </div>
);

export const Cart: React.FC<CartProps> = ({
  cart,
  isOpen,
  onClose,
  onRemoveItem,
  onClearCart,
  onUpdateQuantity,
}) => {
  const [showCheckout, setShowCheckout] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [showAddedToCart, setShowAddedToCart] = useState(false);
  const [orderItemCount, setOrderItemCount] = useState(0);
  const [orderTotal, setOrderTotal] = useState<string | undefined>(undefined);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showRateLimitModal, setShowRateLimitModal] = useState(false);
  const closeButtonRef = React.useRef<HTMLButtonElement>(null);
  const abortRef = React.useRef<AbortController | null>(null);
  // Subscribe to the smallest possible slice of the store so we don't
  // re-render the entire cart on every mutation of unrelated fields.
  const isAllowed = useRateLimitStore((s) => s.isAllowed(10, 300_000));
  const lastSubmission = useRateLimitStore((s) => s.lastSubmission);
  const recordSubmission = useRateLimitStore((s) => s.recordSubmission);
  // Use the same catalog-driven currency + discount tiers as CartPage and
  // CheckoutPage. Hardcoding '₹' / a local tier table here meant a configured
  // admin discount tier or non-LKR currency silently disagreed with the
  // cart and checkout pages — and with what the server charges.
  const { data: catalog, refetch: refetchCatalog } = useCatalog();
  const currency = catalog?.settings?.currency;
  const discountTiers: DiscountTier[] | undefined = catalog?.settings?.discount_tiers;
  const WINDOW_MS = 300_000;
  const cooldownRemaining = React.useMemo(() => {
    if (lastSubmission <= 0) return null;
    const elapsed = Date.now() - lastSubmission;
    if (elapsed >= WINDOW_MS) return null;
    return Math.ceil((WINDOW_MS - elapsed) / 1000);
  }, [lastSubmission]);

  // Auto-open the rate limit modal ONLY when the cooldown first becomes
  // active. Tracking the previous value in a ref lets us detect the rising
  // edge — without it, the effect would re-fire every second as
  // `cooldownRemaining` ticks down and re-pop the modal the user just
  // dismissed.
  const prevCooldownRef = React.useRef<number | null>(null);
  React.useEffect(() => {
    const wasActive = prevCooldownRef.current !== null;
    const isActive = cooldownRemaining !== null;
    if (!wasActive && isActive) {
      setShowRateLimitModal(true);
    }
    prevCooldownRef.current = cooldownRemaining;
  }, [cooldownRemaining]);

  // Auto-close the modal once the cooldown has fully expired. We anchor the
  // timeout to the store's `lastSubmission` timestamp instead of the
  // recomputed `cooldownRemaining` so the timer is stable across re-renders
  // (otherwise every render with a slightly different `cooldownRemaining`
  // reschedules the timer and we can stack dozens in the queue on slow
  // devices or hot HMR sessions).
  const autoCloseTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  React.useEffect(() => {
    if (autoCloseTimerRef.current) {
      clearTimeout(autoCloseTimerRef.current);
      autoCloseTimerRef.current = null;
    }
    if (cooldownRemaining === null) {
      setShowRateLimitModal(false);
      return;
    }
    autoCloseTimerRef.current = setTimeout(() => {
      autoCloseTimerRef.current = null;
      setShowRateLimitModal(false);
    }, cooldownRemaining * 1000);
    return () => {
      if (autoCloseTimerRef.current) {
        clearTimeout(autoCloseTimerRef.current);
        autoCloseTimerRef.current = null;
      }
    };
  }, [cooldownRemaining]);

  React.useEffect(() => {
    if (isOpen && !showConfirmation && !showCheckout && !showAddedToCart) {
      const focusTimeout = window.setTimeout(() => closeButtonRef.current?.focus(), 100);
      return () => window.clearTimeout(focusTimeout);
    }
    return undefined;
  }, [isOpen, showConfirmation, showCheckout, showAddedToCart]);

  React.useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  React.useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  const rawSubtotal = cart.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const subtotal = Number.isFinite(rawSubtotal) ? rawSubtotal : 0;
  const { discountPercentage, discountAmount, total } = calculateDiscount(
    subtotal,
    cart.totalQuantity,
    discountTiers,
  );

  const handleClearCart = () => {
    if (showClearConfirm) {
      onClearCart();
      setShowClearConfirm(false);
    } else {
      setShowClearConfirm(true);
    }
  };

  const handleCheckout = async (customer: Customer) => {
    if (!isAllowed) {
      setShowRateLimitModal(true);
      return;
    }
    setIsSubmitting(true);
    setErrorMessage(null);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const checkoutItems = cart.items.map((item) => ({
        variantId: item.variantId,
        displayName: `${item.scent} (${item.shape}, ${item.color}, ${item.size}g${item.hasLavenderPieces ? ', lavender pieces' : ''})`,
        quantity: item.quantity,
        unitPrice: item.price.toFixed(2),
      }));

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
        } catch {
          data = {};
        }
        if (data.reference) {
          recordSubmission(WINDOW_MS);
          setOrderItemCount(cart.totalQuantity);
          setOrderTotal(data.order?.total);
          setShowConfirmation(true);
          onClearCart();
          return;
        }
      }

      if (response.status >= 400 && response.status < 500) {
        // Surface the server's structured error so the user can see WHY
        // their order failed (validation, out of stock, rate limit, etc.)
        // instead of a generic "try again" message. Cap the body so a
        // pathological 4xx response can't OOM the modal.
        let serverMessage = 'Order failed. Please try again.';
        let serverTotal: string | undefined;
        try {
          const text = await response.text();
          if (text.length > 0 && text.length < 4096) {
            try {
              const parsed = JSON.parse(text) as {
                error?: unknown;
                details?: unknown;
                total?: unknown;
              };
              if (typeof parsed?.error === 'string' && parsed.error.length > 0) {
                serverMessage = parsed.error;
              }
              if (typeof parsed?.total === 'string' && parsed.total.length > 0) {
                serverTotal = parsed.total;
              }
            } catch {
              // Non-JSON body; keep the generic message.
            }
          }
        } catch {
          // Body read failed; keep the generic message.
        }
        if (response.status === 409 && serverTotal) {
          // The price moved under the customer. Refresh the catalog so the
          // displayed total becomes the authoritative one, and tell them what
          // they are now agreeing to pay.
          void refetchCatalog();
          setErrorMessage(
            `${serverMessage} The new total is ${formatMoney(Number(serverTotal), currency)}.`,
          );
          return;
        }
        setErrorMessage(serverMessage);
        return;
      }

      const result = await submitCartToWebhook(
        customer,
        cart.items,
        undefined,
        undefined,
        { signal: controller.signal },
        discountTiers,
        currency,
      );
      if (result.success) {
        recordSubmission(WINDOW_MS);
        setOrderItemCount(cart.totalQuantity);
        // The webhook fallback has no server total to show.
        setOrderTotal(undefined);
        setShowConfirmation(true);
        onClearCart();
      } else {
        setErrorMessage('Failed to send order. Please try again.');
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      console.error('[Cart] Checkout error:', err);
      setErrorMessage('An error occurred. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <>
      {/** biome-ignore lint/a11y/noStaticElementInteractions: backdrop overlay */}
      {/** biome-ignore lint/a11y/useKeyWithClickEvents: backdrop closes on click */}
      <div className="fixed inset-0 bg-ink-800/20 z-40" onClick={onClose} />
      <div className="fixed right-0 top-0 bottom-0 w-full max-w-sm bg-parchment-50 shadow-lift z-50 flex flex-col">
        <div className="flex items-center justify-between p-5 border-b border-parchment-300 bg-terra-400">
          <div className="flex items-center gap-2">
            <IconShoppingCart className="w-5 h-5 text-white" />
            <h2 className="text-lg font-display font-semibold text-white">
              {showConfirmation
                ? 'Thank you!'
                : showAddedToCart
                  ? 'Added to cart'
                  : showCheckout
                    ? 'Checkout'
                    : 'Your Cart'}
            </h2>
            {!showConfirmation && !showAddedToCart && !showCheckout && cart.totalQuantity > 0 && (
              <span className="bg-white text-terra-500 text-xs px-2 py-0.5 rounded-full font-semibold">
                {cart.totalQuantity}
              </span>
            )}
          </div>
          {!showConfirmation && !showAddedToCart && !showCheckout && (
            <button
              type="button"
              ref={closeButtonRef}
              onClick={onClose}
              className="px-3 py-1.5 bg-white/15 hover:bg-white/25 rounded-full text-sm text-white font-medium transition-colors"
              aria-label="Close cart"
            >
              Close
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto">
          {showConfirmation ? (
            <OrderConfirmation
              itemCount={orderItemCount}
              total={orderTotal}
              currency={currency}
              onContinue={onClose}
            />
          ) : showAddedToCart ? (
            <div className="p-8 text-center space-y-5">
              <div className="w-16 h-16 bg-botanical-100 rounded-full flex items-center justify-center mx-auto">
                <IconCheck className="w-8 h-8 text-botanical-600" />
              </div>
              <div>
                <h3 className="font-display text-2xl font-semibold text-ink-700 mb-2">
                  Added to cart!
                </h3>
                <p className="text-ink-400 text-sm">Your soap has been added.</p>
                <p className="text-ink-600 font-medium mt-1">
                  {cart.totalQuantity} soap{cart.totalQuantity > 1 ? 's' : ''} in cart
                </p>
              </div>
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddedToCart(false);
                    setShowCheckout(true);
                  }}
                  className="btn-apothecary btn-primary btn-full"
                >
                  Proceed to Checkout
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="btn-apothecary btn-secondary btn-full"
                >
                  + Order Another
                </button>
              </div>
            </div>
          ) : showCheckout ? (
            <CheckoutForm
              onSubmit={handleCheckout}
              onCancel={() => {
                setShowCheckout(false);
                setErrorMessage(null);
              }}
              isSubmitting={isSubmitting}
              errorMessage={errorMessage}
            />
          ) : (
            <div className="p-4 space-y-3">
              {cart.items.length === 0 ? (
                <div className="text-center py-16">
                  <IconShoppingCart className="w-12 h-12 text-parchment-400 mx-auto mb-4" />
                  <p className="text-ink-400 font-medium mb-1">Your cart is empty</p>
                  <p className="text-ink-300 text-sm">Start creating your soaps above</p>
                </div>
              ) : (
                cart.items.map((item) => (
                  <div key={item.id} className="cart-item">
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-ink-700 truncate">
                        {item.scent}
                        {item.hasLavenderPieces ? ' · +Lavender' : ''}
                      </p>
                      <p className="text-ink-400 text-sm truncate">
                        {item.color} · {item.size}g
                      </p>
                    </div>
                    <div className="flex items-center gap-3 flex-shrink-0">
                      <span className="font-display font-semibold text-ink-700">
                        {formatMoney(item.price * item.quantity, currency)}
                      </span>
                      {onUpdateQuantity ? (
                        <div className="flex items-center gap-1 bg-parchment-100 rounded-full px-1 py-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              item.quantity > 1
                                ? onUpdateQuantity(item.id, item.quantity - 1)
                                : onRemoveItem(item.id)
                            }
                            className="w-7 h-7 flex items-center justify-center rounded-full bg-white shadow-sm hover:bg-parchment-50 text-ink-600 font-semibold text-lg"
                            aria-label="Decrease quantity"
                          >
                            −
                          </button>
                          <span className="w-6 text-center font-semibold text-ink-700">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => onUpdateQuantity(item.id, item.quantity + 1)}
                            className="w-7 h-7 flex items-center justify-center rounded-full bg-white shadow-sm hover:bg-parchment-50 text-ink-600 font-semibold text-lg"
                            aria-label="Increase quantity"
                          >
                            +
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onRemoveItem(item.id)}
                          className="p-2 text-red-400 hover:bg-red-50 rounded-full transition-colors"
                          aria-label="Remove item"
                        >
                          <IconTrash className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {!showConfirmation && !showCheckout && cart.items.length > 0 && (
          <div className="p-4 border-t border-parchment-300 bg-parchment-50 space-y-4">
            {discountPercentage > 0 && (
              <div className="bg-botanical-100 rounded-xl p-3 border border-botanical-300">
                <div className="flex items-center gap-2 text-botanical-700 font-semibold text-sm mb-1">
                  <IconSparkles className="w-4 h-4" />
                  <span className="uppercase text-xs tracking-widest font-accent">
                    Bulk Discount
                  </span>
                  <IconSparkles className="w-4 h-4" />
                </div>
                <p className="text-botanical-600 text-sm">
                  <span className="font-semibold">{discountPercentage}% off</span> on{' '}
                  {cart.totalQuantity} soaps
                </p>
                <p className="text-botanical-500 text-xs">Mix & match any combination</p>
              </div>
            )}
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between text-ink-500">
                <span>
                  {cart.items.length} unique type{cart.items.length > 1 ? 's' : ''}
                </span>
                <span className="font-medium">
                  {cart.totalQuantity} soap{cart.totalQuantity > 1 ? 's' : ''}
                </span>
              </div>
              {discountPercentage > 0 && (
                <div className="flex justify-between text-botanical-600 font-medium">
                  <span>Discount ({discountPercentage}%)</span>
                  <span>- {formatMoney(discountAmount, currency)}</span>
                </div>
              )}
              <div className="flex justify-between text-lg font-display font-semibold text-ink-700 pt-2 border-t border-parchment-300">
                <span>Total</span>
                <span className="text-terra-500">{formatMoney(total, currency)}</span>
              </div>
            </div>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setShowCheckout(true)}
                className="btn-apothecary btn-primary btn-full"
              >
                <IconShoppingCart className="w-4 h-4" />
                Checkout — {formatMoney(total, currency)}
              </button>
              <button
                type="button"
                onClick={handleClearCart}
                className={`btn-apothecary btn-full text-sm py-3 ${showClearConfirm ? 'border-red-400 text-red-500 bg-red-50 hover:bg-red-100' : 'btn-secondary'}`}
              >
                {showClearConfirm ? 'Confirm clear all?' : 'Clear Cart'}
              </button>
            </div>
          </div>
        )}

        {showRateLimitModal && (
          <div className="fixed inset-0 bg-ink-800/40 z-50 flex items-center justify-center p-4">
            <div className="bg-parchment-50 rounded-2xl p-8 max-w-xs w-full text-center shadow-lift">
              <div className="w-14 h-14 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
                <span className="text-red-500 text-2xl font-bold">!</span>
              </div>
              <h3 className="font-display text-xl font-semibold text-ink-700 mb-2">
                Rate limit reached
              </h3>
              <p className="text-ink-400 text-sm mb-6">
                Maximum 10 orders per 5 minutes. Please wait before placing another order.
              </p>
              <button
                type="button"
                onClick={() => setShowRateLimitModal(false)}
                className="btn-apothecary btn-primary btn-full"
              >
                Understood
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
};
