import type { OrderStatus } from '../lib/types';

const STYLES: Record<OrderStatus, string> = {
  pending: 'bg-slate-100 text-slate-700 ring-slate-200',
  confirmed: 'bg-blue-50 text-blue-700 ring-blue-200',
  shipped: 'bg-amber-50 text-amber-800 ring-amber-200',
  delivered: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  cancelled: 'bg-red-50 text-red-700 ring-red-200',
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return (
    <span className={`badge capitalize ${STYLES[status]}`}>
      <span className="badge-dot" aria-hidden />
      {status}
    </span>
  );
}
