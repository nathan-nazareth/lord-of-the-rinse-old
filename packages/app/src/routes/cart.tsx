import { createFileRoute, useNavigate } from '@tanstack/react-router';
import CartPage from '../components/CartPage';
import { useHomeContext } from './-components/home-context';

function CartContent() {
  const navigate = useNavigate();
  const {
    cart,
    removeItem,
    updateQuantity,
    clearCart,
    justOrdered,
    confirmationItemCount,
    lastOrderTotal,
    handleDismissOrdered,
  } = useHomeContext();

  return (
    <CartPage
      cart={cart}
      onBackToForm={() => {
        navigate({ to: '/' });
      }}
      onCheckout={() => navigate({ to: '/checkout' })}
      onRemoveItem={removeItem}
      onClearCart={clearCart}
      onUpdateQuantity={updateQuantity}
      justOrdered={justOrdered}
      orderedItemCount={confirmationItemCount}
      orderedTotal={lastOrderTotal}
      onDismissOrdered={handleDismissOrdered}
    />
  );
}

export const Route = createFileRoute('/cart')({
  beforeLoad: () => {
    document.title = 'Cart';
  },
  component: CartContent,
});
