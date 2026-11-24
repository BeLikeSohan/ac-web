import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import type { OrderDetail, OrderList, OrderStatus } from '../lib/types';

export const ORDERS_REFRESH_MS = 10_000;

export interface OrderQuery {
  page: number;
  pageSize: number;
  status: '' | OrderStatus;
  from: string;
  to: string;
  q: string;
}

/** Mirrors the backend's ALLOWED_TRANSITIONS. */
export const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: [],
  confirmed: ['shipped', 'cancelled'],
  shipped: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
};

export function toOrderQueryString(q: OrderQuery): string {
  const p = new URLSearchParams({ page: String(q.page), pageSize: String(q.pageSize) });
  if (q.status) p.set('status', q.status);
  if (q.from) p.set('from', q.from);
  if (q.to) p.set('to', q.to);
  if (q.q.trim()) p.set('q', q.q.trim());
  return p.toString();
}

export function useOrders(storeId: string, query: OrderQuery) {
  return useQuery({
    queryKey: ['orders', storeId, 'list', query],
    queryFn: () => api<OrderList>(`/api/stores/${storeId}/orders?${toOrderQueryString(query)}`),
    placeholderData: keepPreviousData,
    refetchInterval: ORDERS_REFRESH_MS,
  });
}

export function useOrder(storeId: string, orderId: string) {
  return useQuery({
    queryKey: ['orders', storeId, 'detail', orderId],
    queryFn: () => api<OrderDetail>(`/api/stores/${storeId}/orders/${orderId}`),
    refetchInterval: ORDERS_REFRESH_MS,
  });
}

export function useUpdateOrderStatus(storeId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: OrderStatus }) =>
      api<OrderDetail>(`/api/stores/${storeId}/orders/${id}/status`, { method: 'PATCH', body: { status } }),
    // Cancelling restores stock, so the product list is stale too.
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['orders', storeId] });
      qc.invalidateQueries({ queryKey: ['products', storeId] });
    },
  });
}
