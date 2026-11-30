import { createFileRoute, Link, redirect } from '@tanstack/react-router';
import { AdminNav } from '@/components/admin/AdminNav';
import { OrderStatusBadge } from '@/components/admin/OrderStatusBadge';
import { useAdminOrder, useRetryNotification, useUpdateOrderStatus } from '@/hooks/useAdminOrders';
import { useCatalog } from '@/hooks/useCatalog';
import { useAdminStore } from '@/stores/useAdminStore';
import type { AdminOrderStatus } from '@/types/admin';
import { formatMoney } from '@/utils/currency';

export const Route = createFileRoute('/admin/orders/$id')({
  beforeLoad: ({ params }) => {
    document.title = `Order ${params.id} · Admin · Lord of the Rinse`;
    const store = useAdminStore.getState();
    if (store.isTokenExpired()) store.clearAuth();
    if (!store.isAuthenticated) {
      throw redirect({ to: '/admin' });
    }
  },
  component: AdminOrderDetail,
});

const TRANSITION_LABELS: Record<AdminOrderStatus, string> = {
  new: 'Back to new',
  processing: 'Start processing',
  fulfilled: 'Mark fulfilled',
  cancelled: 'Cancel order',
};

function AdminOrderDetail() {
  const { id } = Route.useParams();
  const isAuthenticated = useAdminStore((s) => s.isAuthenticated);
  const { data, isLoading, error } = useAdminOrder(id);
  const updateStatus = useUpdateOrderStatus();
  const retryNotification = useRetryNotification();
  const { data: catalog } = useCatalog();
  const currency = catalog?.settings?.currency;

  if (!isAuthenticated) return null;
  if (isLoading) return <div className="p-8">Loading order…</div>;
  if (error) {
    return <div className="p-8 text-red-700">Failed to load order: {error.message}</div>;
  }
  if (!data) return null;

  const { order, lines, notifications, allowedTransitions } = data;

  return (
    <div className="p-6">
      <AdminNav />
      <div className="mt-4 mb-4">
        <Link to="/admin/orders" className="text-sm text-ink-500 hover:underline">
          ← All orders
        </Link>
        <div className="flex items-center gap-3 mt-2">
          <h1 className="text-2xl font-semibold">{order.reference}</h1>
          <OrderStatusBadge status={order.status} />
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <section>
          <h2 className="font-semibold mb-2">Customer</h2>
          <p>{order.customerName}</p>
          <p className="text-ink-600">{order.customerEmail}</p>
          {order.customerPhone ? <p className="text-ink-600">{order.customerPhone}</p> : null}
          <p className="mt-2">
            Total:{' '}
            <span className="font-semibold">{formatMoney(Number(order.total), currency)}</span>
          </p>
          <p className="text-sm text-ink-500 mt-1">
            Placed {new Date(order.createdAt).toLocaleString()} · updated{' '}
            {new Date(order.updatedAt).toLocaleString()}
          </p>

          {allowedTransitions.length > 0 ? (
            <div className="mt-4 flex flex-wrap gap-2">
              {allowedTransitions.map((status) => (
                <button
                  key={status}
                  type="button"
                  disabled={updateStatus.isPending}
                  onClick={() => updateStatus.mutate({ id: order.id, status })}
                  className={`rounded-md border px-3 py-1.5 text-sm disabled:opacity-50 ${
                    status === 'cancelled'
                      ? 'border-red-300 text-red-700 hover:bg-red-50'
                      : 'border-ink-300 text-ink-700 hover:bg-ink-50'
                  }`}
                >
                  {TRANSITION_LABELS[status]}
                </button>
              ))}
            </div>
          ) : (
            <p className="text-sm text-ink-500 mt-4">No further status changes are allowed.</p>
          )}
          {updateStatus.error ? (
            <p className="text-sm text-red-700 mt-2">{updateStatus.error.message}</p>
          ) : null}
        </section>

        <section>
          <h2 className="font-semibold mb-2">Items</h2>
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-ink-200 text-ink-500">
                <th className="py-1.5 pr-3">Item</th>
                <th className="py-1.5 pr-3">Qty</th>
                <th className="py-1.5 pr-3">Price</th>
                <th className="py-1.5 pr-3">From stock</th>
                <th className="py-1.5 pr-3">To make</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <tr key={line.id} className="border-b border-ink-100">
                  <td className="py-1.5 pr-3">{line.displayName}</td>
                  <td className="py-1.5 pr-3">{line.quantity}</td>
                  <td className="py-1.5 pr-3">{formatMoney(Number(line.unitPrice), currency)}</td>
                  <td className="py-1.5 pr-3">{line.allocatedFromStock}</td>
                  <td className="py-1.5 pr-3">{line.quantityToProduce}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <h2 className="font-semibold mt-6 mb-2">Notifications</h2>
          {notifications.length === 0 ? (
            <p className="text-sm text-ink-500">No notification attempts.</p>
          ) : (
            notifications.map((notification) => (
              <div key={notification.id} className="border border-ink-200 rounded-md p-3 mb-2">
                <div className="flex items-center justify-between">
                  <span className="font-medium">{notification.provider}</span>
                  <span className="text-sm text-ink-500">{notification.status}</span>
                </div>
                <p className="text-sm text-ink-500 mt-1">
                  Attempts: {notification.attempts}
                  {notification.lastError ? ` · ${notification.lastError}` : ''}
                </p>
                {notification.status !== 'sent' ? (
                  <button
                    type="button"
                    disabled={retryNotification.isPending}
                    onClick={() => retryNotification.mutate(order.id)}
                    className="mt-2 text-sm text-amber-700 hover:underline disabled:opacity-50"
                  >
                    Retry notification
                  </button>
                ) : null}
              </div>
            ))
          )}
          {retryNotification.error ? (
            <p className="text-sm text-red-700">{retryNotification.error.message}</p>
          ) : null}
        </section>
      </div>
    </div>
  );
}
