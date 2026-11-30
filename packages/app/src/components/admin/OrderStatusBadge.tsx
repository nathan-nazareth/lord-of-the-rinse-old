import type { AdminOrderStatus } from '@/types/admin';

const STATUS_STYLES: Record<AdminOrderStatus, string> = {
  new: 'bg-blue-100 text-blue-800',
  processing: 'bg-amber-100 text-amber-800',
  fulfilled: 'bg-green-100 text-green-800',
  cancelled: 'bg-red-100 text-red-800',
};

export function OrderStatusBadge({ status }: { status: AdminOrderStatus }) {
  return (
    <span
      className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[status] ?? 'bg-ink-100 text-ink-700'}`}
    >
      {status}
    </span>
  );
}
