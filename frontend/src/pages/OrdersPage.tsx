import { Inbox, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { EmptyState, PageHeader } from '../components/Brand';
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
      <PageHeader title="Orders" description="Orders placed by customers in chat. Click one to update its status." />

      <div className="mt-6 flex flex-wrap items-end justify-between gap-3">
        <div role="tablist" aria-label="Order status" className="segmented flex-wrap">
          {TABS.map((t) => (
            <button key={t.label} role="tab" aria-selected={filters.status === t.value} onClick={() => setFilter({ status: t.value })} className="segmented-item">
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div className="relative w-56">
            <label htmlFor="order-search" className="sr-only">
              Search orders
            </label>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input id="order-search" className="input pl-9" placeholder="Order # or phone" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div>
            <label htmlFor="order-from" className="label !mb-1 text-xs">
              From
            </label>
            <input id="order-from" type="date" className="input" value={filters.from} max={filters.to || undefined} onChange={(e) => setFilter({ from: e.target.value })} />
          </div>
          <div>
            <label htmlFor="order-to" className="label !mb-1 text-xs">
              To
            </label>
            <input id="order-to" type="date" className="input" value={filters.to} min={filters.from || undefined} onChange={(e) => setFilter({ to: e.target.value })} />
          </div>
        </div>
      </div>

      <div className="card mt-4 overflow-x-auto !p-0">
        {orders.isLoading ? (
          <Spinner label="Loading orders…" />
        ) : orders.error ? (
          <p className="p-6 text-sm text-red-600" role="alert">
            {orders.error.message}
          </p>
        ) : !data || data.items.length === 0 ? (
          <EmptyState icon={filtered ? Search : Inbox} title={filtered ? 'No orders match your filters.' : 'No orders yet. They will show up here when customers order in chat.'} />
        ) : (
          <table className="table min-w-[56rem]">
            <thead>
              <tr>
                <th>Order</th>
                <th>Date</th>
                <th>Customer</th>
                <th>Phone</th>
                <th>Items</th>
                <th className="text-right">Total</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((o) => (
                <tr key={o.id} className="cursor-pointer" onClick={() => setOpenId(o.id)}>
                  <td>
                    <button className="font-mono text-sm font-medium text-brand-600 hover:underline dark:text-brand-700" aria-label={`Open order ${o.order_number}`}>
                      #{o.order_number}
                    </button>
                  </td>
                  <td className="whitespace-nowrap text-slate-500">{new Date(o.created_at).toLocaleDateString()}</td>
                  <td className="font-medium text-slate-900">{o.customer_name}</td>
                  <td className="whitespace-nowrap text-slate-500">{o.phone}</td>
                  <td className="max-w-xs truncate text-slate-600">{o.items.map((i) => `${i.quantity} × ${i.product_name}`).join(', ')}</td>
                  <td className="text-right font-medium tabular-nums text-slate-900">{money.format(o.total_amount)}</td>
                  <td>
                    <OrderStatusBadge status={o.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {data && data.total > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-500">
          <span className="flex items-center gap-2">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
            </span>
            {data.total} order{data.total === 1 ? '' : 's'} · refreshes every 10 s
          </span>
          <div className="flex items-center gap-2">
            <button className="btn-secondary !min-h-9" disabled={filters.page <= 1} onClick={() => setFilters((f) => ({ ...f, page: f.page - 1 }))}>
              Previous
            </button>
            <span className="px-1 tabular-nums">
              Page {filters.page} of {totalPages}
            </span>
            <button className="btn-secondary !min-h-9" disabled={filters.page >= totalPages} onClick={() => setFilters((f) => ({ ...f, page: f.page + 1 }))}>
              Next
            </button>
          </div>
        </div>
      )}

      {openId && <OrderDrawer storeId={storeId} orderId={openId} currency={currency} onClose={() => setOpenId(null)} />}
    </div>
  );
}
