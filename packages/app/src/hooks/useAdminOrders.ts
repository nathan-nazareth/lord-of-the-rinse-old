import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchWithAuth } from '@/hooks/useAdminCatalog';
import { useAdminStore } from '@/stores/useAdminStore';
import type {
  AdminOrder,
  AdminOrderLine,
  AdminOrderNotification,
  AdminOrderStatus,
} from '@/types/admin';

// Orders live at /api/orders (Postgres), not under /api/admin: that is the
// path checkout writes to and the path the order notification webhook reads.
const API_BASE = '/api/orders';

export interface AdminOrderDetail {
  order: AdminOrder;
  lines: AdminOrderLine[];
  notifications: AdminOrderNotification[];
  /** The statuses the server accepts next. The server owns that policy. */
  allowedTransitions: AdminOrderStatus[];
}

export function useAdminOrders() {
  const authToken = useAdminStore((s) => s.authToken);
  return useQuery({
    queryKey: ['admin', 'orders', authToken],
    queryFn: () => fetchWithAuth<{ orders: AdminOrder[]; total?: number }>(API_BASE, {}, authToken),
    enabled: Boolean(authToken),
  });
}

export function useAdminOrder(id: string) {
  const authToken = useAdminStore((s) => s.authToken);
  return useQuery({
    queryKey: ['admin', 'orders', 'detail', id, authToken],
    queryFn: () => fetchWithAuth<AdminOrderDetail>(`${API_BASE}/${id}`, {}, authToken),
    enabled: Boolean(authToken) && Boolean(id),
  });
}

export function useUpdateOrderStatus() {
  const authToken = useAdminStore((s) => s.authToken);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: AdminOrderStatus }) =>
      fetchWithAuth<{ order: AdminOrder }>(
        `${API_BASE}/${id}/status`,
        { method: 'PATCH', body: JSON.stringify({ status }) },
        authToken,
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'orders'] });
    },
  });
}

export function useRetryNotification() {
  const authToken = useAdminStore((s) => s.authToken);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      fetchWithAuth<{ notification: AdminOrderNotification }>(
        `${API_BASE}/${id}/retry-notification`,
        { method: 'POST' },
        authToken,
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'orders'] });
    },
  });
}
