import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { OrderStatusBadge } from '../components/OrderStatusBadge';
import { Spinner } from '../components/Spinner';
import { useStore } from '../context/StoreContext';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useOrders, type OrderQuery } from '../hooks/useOrders';
import { OrderDrawer } from './OrderDrawer';

const PAGE_SIZE = 20;
const TABS: { value: OrderQuery['status']; label: string }[] = [
  { value: '', label: 'All' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'shipped', label: 'Shipped' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
];

export function OrdersPage() {
  const { store } = useStore();
  if (!store) return null;
  return <OrdersView key={store.id} storeId={store.id} currency={store.currency} />;
}

function OrdersView({ storeId, currency }: { storeId: string; currency: string }) {
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search, 300);
  const [filters, setFilters] = useState({ status: '' as OrderQuery['status'], from: '', to: '', page: 1 });
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => setFilters((f) => (f.page === 1 ? f : { ...f, page: 1 })), [q]);

  const orders = useOrders(storeId, { ...filters, q, pageSize: PAGE_SIZE });
  const setFilter = (patch: Partial<typeof filters>) => setFilters((f) => ({ ...f, page: 1, ...patch }));
  const money = new Intl.NumberFormat('en-BD', { style: 'currency', currency, maximumFractionDigits: 2 });
  const data = orders.data;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const filtered = Boolean(q || filters.status || filters.from || filters.to);

  return (
    <div>
      <h1 className="text-2xl font-bold">Orders</h1>

      <div role="tablist" aria-label="Order status" className="mt-4 flex flex-wrap gap-1">
        {TABS.map((t) => (
          <button
            key={t.label}
            role="tab"
            aria-selected={filters.status === t.value}
            onClick={() => setFilter({ status: t.value })}
            className={`rounded-lg px-4 py-2 font-medium ${filters.status === t.value ? 'bg-brand-600 text-white' : 'text-slate-700 hover:bg-slate-100'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div className="relative min-w-56 flex-1">
          <label htmlFor="order-search" className="sr-only">
            Search orders
          </label>
          <Search className="pointer-events-none absolute left-3 top-3.5 h-5 w-5 text-slate-400" />
          <input id="order-search" className="input pl-10" placeholder="Order # or phone" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div>
          <label htmlFor="order-from" className="label">
            From
          </label>
          <input id="order-from" type="date" className="input" value={filters.from} max={filters.to || undefined} onChange={(e) => setFilter({ from: e.target.value })} />
        </div>
        <div>
          <label htmlFor="order-to" className="label">
            To
          </label>
          <input id="order-to" type="date" className="input" value={filters.to} min={filters.from || undefined} onChange={(e) => setFilter({ to: e.target.value })} />
        </div>
      </div>

      <div className="card mt-4 overflow-x-auto !p-0">
        {orders.isLoading ? (
          <Spinner label="Loading orders…" />
        ) : orders.error ? (
          <p className="p-6 text-red-600" role="alert">
            {orders.error.message}
          </p>
        ) : !data || data.items.length === 0 ? (
          <p className="p-10 text-center text-slate-600">{filtered ? 'No orders match your filters.' : 'No orders yet. They will show up here when customers order in chat.'}</p>
        ) : (
          <table className="w-full min-w-[56rem] text-left">
            <thead className="border-b border-slate-200 text-sm text-slate-500">
              <tr>
                <th className="p-3 font-medium">Order</th>
                <th className="p-3 font-medium">Date</th>
                <th className="p-3 font-medium">Customer</th>
                <th className="p-3 font-medium">Phone</th>
                <th className="p-3 font-medium">Items</th>
                <th className="p-3 text-right font-medium">Total</th>
                <th className="p-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.items.map((o) => (
                <tr key={o.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setOpenId(o.id)}>
                  <td className="p-3 font-medium">
                    <button className="text-brand-700 underline" aria-label={`Open order ${o.order_number}`}>
                      #{o.order_number}
                    </button>
                  </td>
                  <td className="p-3 text-slate-600">{new Date(o.created_at).toLocaleDateString()}</td>
                  <td className="p-3">{o.customer_name}</td>
                  <td className="p-3 text-slate-600">{o.phone}</td>
                  <td className="p-3 text-slate-600">{o.items.map((i) => `${i.quantity} × ${i.product_name}`).join(', ')}</td>
                  <td className="p-3 text-right tabular-nums">{money.format(o.total_amount)}</td>
                  <td className="p-3">
                    <OrderStatusBadge status={o.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {data && data.total > 0 && (
        <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
          <span>
            {data.total} order{data.total === 1 ? '' : 's'} · refreshes every 10 s
          </span>
          <div className="flex items-center gap-2">
            <button className="btn-ghost border border-slate-300" disabled={filters.page <= 1} onClick={() => setFilters((f) => ({ ...f, page: f.page - 1 }))}>
              Previous
            </button>
            <span>
              Page {filters.page} of {totalPages}
            </span>
            <button className="btn-ghost border border-slate-300" disabled={filters.page >= totalPages} onClick={() => setFilters((f) => ({ ...f, page: f.page + 1 }))}>
              Next
            </button>
          </div>
        </div>
      )}

      {openId && <OrderDrawer storeId={storeId} orderId={openId} currency={currency} onClose={() => setOpenId(null)} />}
    </div>
  );
}
