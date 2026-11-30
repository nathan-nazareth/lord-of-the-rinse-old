import { IconAlertCircle } from '@tabler/icons-react';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { SoapForm } from '../components/SoapForm';
import { useHomeContext } from './-components/home-context';

function IndexContent() {
  const {
    cart,
    formSectionRef,
    handleAddToCart,
    legacyCartCleared,
    dismissLegacyToast,
    cartFullNotice,
    dismissCartFullNotice,
  } = useHomeContext();
  const navigate = useNavigate();

  return (
    <div className="apothecary-bg">
      {/* Legacy cart toast */}
      {legacyCartCleared && (
        <button
          type="button"
          className="toast-apothecary"
          aria-label="Dismiss notification: Your cart was cleared due to a format update"
          onClick={dismissLegacyToast}
        >
          <div className="w-7 h-7 bg-white/20 rounded-full flex items-center justify-center flex-shrink-0">
            <IconAlertCircle className="w-4 h-4" />
          </div>
          <span>Your cart was cleared due to a format update. Please add items again.</span>
        </button>
      )}
      {/* Cart full toast — surfaced when addItem rejects the click because
          MAX_CART_ITEMS was hit. Without this, the click silently no-ops. */}
      {cartFullNotice && (
        <button
          type="button"
          className="toast-apothecary"
          aria-label="Dismiss notification: Your cart is full"
          onClick={dismissCartFullNotice}
        >
          <div className="w-7 h-7 bg-white/20 rounded-full flex items-center justify-center flex-shrink-0">
            <IconAlertCircle className="w-4 h-4" />
          </div>
          <span>Your cart is full (max 20 items). Remove an item or proceed to checkout.</span>
        </button>
      )}
      <div className="relative z-base min-h-screen py-8 px-4">
        <div className="max-w-5xl mx-auto">
          <main
            id="main-content"
            ref={formSectionRef}
            aria-label="Build your soap"
            className="page-enter relative animate-enter delay-2"
          >
            <div className="card-apothecary p-6 md:p-10">
              <SoapForm
                cart={cart}
                onAddToCart={handleAddToCart}
                onGoToCart={() => navigate({ to: '/cart' })}
                onGoToCheckout={() => navigate({ to: '/checkout' })}
              />
            </div>
          </main>

          <footer className="mt-14 text-center animate-enter delay-3">
            <p className="font-display italic text-ink-500 text-lg mb-4">
              &ldquo;Made with love and nature&apos;s botanicals&rdquo;
            </p>
          </footer>
        </div>
      </div>
    </div>
  );
}

export const Route = createFileRoute('/')({
  beforeLoad: () => {
    document.title = 'Lord of the Rinse';
  },
  component: IndexContent,
});
