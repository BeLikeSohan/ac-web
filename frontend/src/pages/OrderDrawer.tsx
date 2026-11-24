import { MessageCircle, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { OrderStatusBadge } from '../components/OrderStatusBadge';
import { Spinner } from '../components/Spinner';
import { useToast } from '../context/ToastContext';
import { ALLOWED_TRANSITIONS, useOrder, useUpdateOrderStatus } from '../hooks/useOrders';
import type { OrderStatus } from '../lib/types';

const ACTION_LABEL: Partial<Record<OrderStatus, string>> = {
  shipped: 'Mark as shipped',
  delivered: 'Mark as delivered',
  cancelled: 'Cancel order',
};

/** Only the transitions the backend allows from `status` get a button. */
export function StatusButtons({ status, busy, onPick }: { status: OrderStatus; busy?: boolean; onPick: (s: OrderStatus) => void }) {
  const next = ALLOWED_TRANSITIONS[status];
  if (next.length === 0) return <p className="text-sm text-slate-500">This order is {status}; no further changes.</p>;
  return (
    <div className="flex flex-wrap gap-2">
      {next.map((s) => (
        <button
          key={s}
          disabled={busy}
          onClick={() => onPick(s)}
          className={s === 'cancelled' ? 'btn-danger-outline' : 'btn-primary'}
        >
          {ACTION_LABEL[s]}
        </button>
      ))}
    </div>
  );
}

interface Props {
  storeId: string;
  orderId: string;
  currency: string;
  onClose: () => void;
}

export function OrderDrawer({ storeId, orderId, currency, onClose }: Props) {
  const toast = useToast();
  const order = useOrder(storeId, orderId);
  const update = useUpdateOrderStatus(storeId);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const money = new Intl.NumberFormat('en-BD', { style: 'currency', currency, maximumFractionDigits: 2 });
  const o = order.data;

  const change = (status: OrderStatus) =>
    update.mutate(
      { id: orderId, status },
      {
        onSuccess: () => {
          toast.success(status === 'cancelled' ? 'Order cancelled and stock restored.' : `Order marked as ${status}.`);
          setConfirmCancel(false);
        },
        onError: (e) => {
          toast.error(e.message);
          setConfirmCancel(false);
        },
      },
    );

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="overlay" onClick={onClose} aria-hidden />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Order details"
        className="relative flex h-full w-full max-w-lg animate-slide-in flex-col border-l border-slate-200 bg-surface shadow-pop"
      >
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">{o ? `Order #${o.order_number}` : 'Order'}</h2>
            {o && <p className="mt-0.5 text-sm text-slate-500">{new Date(o.created_at).toLocaleString()}</p>}
          </div>
          <button onClick={onClose} aria-label="Close" className="btn-icon -mr-2 -mt-1">
            <X className="h-5 w-5" />
          </button>
        </header>
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {order.isLoading ? (
            <Spinner label="Loading order…" />
          ) : order.error || !o ? (
            <p className="text-sm text-red-600" role="alert">
              {order.error?.message ?? 'Order not found'}
            </p>
          ) : (
            <>
              <OrderStatusBadge status={o.status} />

              <section>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Items</h3>
                <ul className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200 text-sm">
                  {o.items.map((i) => (
                    <li key={i.id} className="flex justify-between gap-3 px-4 py-3">
                      <span className="text-slate-900">
                        <span className="tabular-nums text-slate-500">{i.quantity} ×</span> {i.product_name}
                        {(i.size || i.color) && <span className="text-slate-500"> ({[i.size, i.color].filter(Boolean).join(', ')})</span>}
                      </span>
                      <span className="tabular-nums text-slate-900">{money.format(i.unit_price * i.quantity)}</span>
                    </li>
                  ))}
                  <li className="flex justify-between gap-3 bg-slate-50 px-4 py-3 font-semibold text-slate-900">
                    <span>Total</span>
                    <span className="tabular-nums">{money.format(o.total_amount)}</span>
                  </li>
                </ul>
              </section>

              <section>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Customer</h3>
                <div className="rounded-lg border border-slate-200 p-4 text-sm">
                  <p className="font-medium text-slate-900">{o.customer_name}</p>
                  <p className="mt-0.5 text-slate-600">{o.phone}</p>
                  <p className="mt-2 text-slate-600">{o.delivery_address}</p>
                  {o.conversation_id && (
                    <Link className="link mt-3 inline-flex items-center gap-1" to={`/app/conversations?c=${o.conversation_id}`}>
                      <MessageCircle className="h-4 w-4" /> View conversation
                    </Link>
                  )}
                </div>
              </section>

              <section>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Update status</h3>
                <StatusButtons status={o.status} busy={update.isPending} onPick={(s) => (s === 'cancelled' ? setConfirmCancel(true) : change(s))} />
              </section>
            </>
          )}
        </div>
      </aside>

      <ConfirmDialog open={confirmCancel} title="Cancel this order?" confirmLabel="Cancel order" busy={update.isPending} onConfirm={() => change('cancelled')} onCancel={() => setConfirmCancel(false)}>
        <p>The customer's order will be cancelled and the ordered items will be added back to stock. This cannot be undone.</p>
      </ConfirmDialog>
    </div>
  );
}
