import { createFileRoute, Link, redirect } from '@tanstack/react-router';
import { AdminNav } from '@/components/admin/AdminNav';
import { OrderStatusBadge } from '@/components/admin/OrderStatusBadge';
import { useAdminOrders } from '@/hooks/useAdminOrders';
import { useCatalog } from '@/hooks/useCatalog';
import { useAdminStore } from '@/stores/useAdminStore';
import { formatMoney } from '@/utils/currency';

export const Route = createFileRoute('/admin/orders/')({
  beforeLoad: () => {
    document.title = 'Orders · Admin · Lord of the Rinse';
    const store = useAdminStore.getState();
    if (store.isTokenExpired()) store.clearAuth();
    if (!store.isAuthenticated) {
      throw redirect({ to: '/admin' });
    }
  },
  component: AdminOrdersIndex,
});

function AdminOrdersIndex() {
  const isAuthenticated = useAdminStore((s) => s.isAuthenticated);
  const { data, isLoading, error } = useAdminOrders();
  const { data: catalog } = useCatalog();
  const currency = catalog?.settings?.currency;

  if (!isAuthenticated) return null;
  if (isLoading) return <div className="p-8">Loading orders…</div>;
  if (error) {
    return <div className="p-8 text-red-700">Failed to load orders: {error.message}</div>;
  }

  const orders = data?.orders ?? [];

  return (
    <div className="p-6">
      <AdminNav />
      <div className="flex items-center justify-between mt-4 mb-4">
        <h1 className="text-2xl font-semibold">Orders</h1>
        <span className="text-sm text-ink-500">{data?.total ?? orders.length} total</span>
      </div>

      {orders.length === 0 ? (
        <p className="text-ink-500">No orders yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-ink-200 text-sm text-ink-500">
                <th className="py-2 pr-4">Reference</th>
                <th className="py-2 pr-4">Customer</th>
                <th className="py-2 pr-4">Total</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2 pr-4">Placed</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => (
                <tr key={order.id} className="border-b border-ink-100">
                  <td className="py-2 pr-4">
                    <Link
                      to="/admin/orders/$id"
                      params={{ id: order.id }}
                      className="text-amber-700 hover:underline"
                    >
                      {order.reference}
                    </Link>
                  </td>
                  <td className="py-2 pr-4">
                    <div>{order.customerName}</div>
                    <div className="text-sm text-ink-500">{order.customerEmail}</div>
                  </td>
                  <td className="py-2 pr-4">{formatMoney(Number(order.total), currency)}</td>
                  <td className="py-2 pr-4">
                    <OrderStatusBadge status={order.status} />
                  </td>
                  <td className="py-2 pr-4 text-sm text-ink-500">
                    {new Date(order.createdAt).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
