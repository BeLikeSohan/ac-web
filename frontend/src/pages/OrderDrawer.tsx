import { X } from 'lucide-react';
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
          className={s === 'cancelled' ? 'btn border border-red-300 text-red-700 hover:bg-red-50' : 'btn-primary'}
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
      <div className="absolute inset-0 bg-slate-900/40" onClick={onClose} aria-hidden />
      <aside role="dialog" aria-modal="true" aria-label="Order details" className="relative flex h-full w-full max-w-lg flex-col bg-white shadow-xl">
        <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 className="text-lg font-bold">{o ? `Order #${o.order_number}` : 'Order'}</h2>
          <button onClick={onClose} aria-label="Close" className="rounded p-1 hover:bg-slate-100">
            <X className="h-6 w-6" />
          </button>
        </header>
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {order.isLoading ? (
            <Spinner label="Loading order…" />
          ) : order.error || !o ? (
            <p className="text-red-600" role="alert">
              {order.error?.message ?? 'Order not found'}
            </p>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <OrderStatusBadge status={o.status} />
                <span className="text-sm text-slate-500">{new Date(o.created_at).toLocaleString()}</span>
              </div>

              <section>
                <h3 className="mb-2 font-semibold">Items</h3>
                <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {o.items.map((i) => (
                    <li key={i.id} className="flex justify-between gap-3 p-3">
                      <span>
                        {i.quantity} × {i.product_name}
                        {(i.size || i.color) && <span className="text-slate-500"> ({[i.size, i.color].filter(Boolean).join(', ')})</span>}
                      </span>
                      <span className="tabular-nums">{money.format(i.unit_price * i.quantity)}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-right font-semibold">Total: {money.format(o.total_amount)}</p>
              </section>

              <section>
                <h3 className="mb-1 font-semibold">Customer</h3>
                <p>{o.customer_name}</p>
                <p className="text-slate-600">{o.phone}</p>
                <p className="mt-1 text-slate-600">{o.delivery_address}</p>
                {o.conversation_id && (
                  <Link className="mt-2 inline-block text-brand-700 underline" to={`/app/conversations?c=${o.conversation_id}`}>
                    View conversation
                  </Link>
                )}
              </section>

              <section>
                <h3 className="mb-2 font-semibold">Update status</h3>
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
