import { AlertTriangle, CheckCircle2, MessageCircle, Package, ShoppingBag } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Spinner } from '../components/Spinner';
import { StockBadge } from '../components/StockBadge';
import { useStore } from '../context/StoreContext';
import { RANGE_OPTIONS, useAnalytics, type RangeDays } from '../hooks/useAnalytics';
import type { AnalyticsSummary } from '../lib/types';

/** The bot's end-to-end target for a text message. */
export const RESPONSE_TARGET_MS = 2500;

export const formatPercent = (v: number | null) => (v === null ? '—' : `${Math.round(v * 1000) / 10}%`);
export const formatMs = (v: number | null) => (v === null ? '—' : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${v} ms`);

const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function OverviewPage() {
  const { store } = useStore();
  if (!store) return null;
  return <OverviewView key={store.id} storeId={store.id} currency={store.currency} />;
}

function OverviewView({ storeId, currency }: { storeId: string; currency: string }) {
  const [days, setDays] = useState<RangeDays>(30);
  const { data, isPending, error, refetch } = useAnalytics(storeId, days);
  const money = new Intl.NumberFormat('en-BD', { style: 'currency', currency, maximumFractionDigits: 0 });

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Overview</h1>
        <div role="group" aria-label="Date range" className="inline-flex rounded-lg border border-slate-300 bg-white p-1">
          {RANGE_OPTIONS.map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={days === d}
              onClick={() => setDays(d)}
              className={`min-h-9 rounded-md px-4 text-base font-medium transition ${days === d ? 'bg-brand-600 text-white' : 'text-slate-700 hover:bg-slate-100'}`}
            >
              {d} days
            </button>
          ))}
        </div>
      </div>

      {isPending ? (
        <Spinner label="Loading your numbers…" />
      ) : error || !data ? (
        <div className="card mt-6 text-center" role="alert">
          <p className="font-semibold">We could not load the overview.</p>
          <p className="text-slate-600">{error?.message}</p>
          <button className="btn-primary mt-4" onClick={() => refetch()}>
            Try again
          </button>
        </div>
      ) : (
        <Summary data={data} money={money} />
      )}
    </div>
  );
}

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="card !p-5" data-testid="kpi">
      <p className="text-sm font-medium text-slate-600">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
      {hint && <p className="text-sm text-slate-500">{hint}</p>}
    </div>
  );
}

function Summary({ data, money }: { data: AnalyticsSummary; money: Intl.NumberFormat }) {
  const { sales, inventory, bot } = data;
  const noData = sales.totalOrders === 0 && bot.conversations === 0;

  return (
    <div className="mt-6 space-y-6">
      {noData && (
        <div className="card flex items-start gap-3 border-brand-100 bg-brand-50" data-testid="empty-overview">
          <MessageCircle className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" />
          <p className="text-slate-700">
            No orders or conversations in this period yet. Try the bot in the{' '}
            <Link to="/app/playground" className="font-semibold text-brand-700 underline">
              Playground
            </Link>
            , or pick a longer range.
          </p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Revenue" value={money.format(sales.revenue)} hint="Cancelled orders excluded" />
        <Kpi label="Orders" value={String(sales.totalOrders)} />
        <Kpi label="Average order value" value={money.format(sales.averageOrderValue)} />
        <Kpi label="Conversion rate" value={formatPercent(bot.conversionRate)} hint={`${bot.conversations} conversations`} />
      </div>

      <div className="card">
        <h2 className="text-lg font-semibold">Orders and revenue per day</h2>
        {sales.totalOrders === 0 ? (
          <Empty icon={ShoppingBag} text="No orders in this period yet." />
        ) : (
          <div className="mt-4 h-72" data-testid="sales-chart">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={sales.ordersByDay} margin={{ top: 5, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fontSize: 12 }} minTickGap={24} />
                <YAxis yAxisId="orders" allowDecimals={false} tick={{ fontSize: 12 }} width={32} />
                <YAxis yAxisId="revenue" orientation="right" tick={{ fontSize: 12 }} width={56} tickFormatter={(v: number) => (v >= 1000 ? `${v / 1000}k` : String(v))} />
                <Tooltip
                  labelFormatter={(l) => shortDate(String(l))}
                  formatter={(v, name) => (name === 'Revenue' ? money.format(Number(v)) : v)}
                />
                <Area yAxisId="orders" type="monotone" dataKey="orders" name="Orders" stroke="#059669" fill="#10b981" fillOpacity={0.15} strokeWidth={2} />
                <Line yAxisId="revenue" type="monotone" dataKey="revenue" name="Revenue" stroke="#4f46e5" strokeWidth={2} dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
            <p className="mt-1 flex gap-4 text-sm text-slate-600">
              <span className="flex items-center gap-1.5"><i className="inline-block h-0.5 w-4 bg-emerald-600" /> Orders (left)</span>
              <span className="flex items-center gap-1.5"><i className="inline-block h-0.5 w-4 bg-brand-600" /> Revenue (right)</span>
            </p>
          </div>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card">
          <h2 className="text-lg font-semibold">Top products</h2>
          <TopProducts items={sales.topProducts} money={money} />
        </div>
        <BotCard bot={bot} />
      </div>

      <div className="card">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">Low stock</h2>
          <p className="text-sm text-slate-600">
            {inventory.outOfStockCount} of {inventory.totalProducts} active products out of stock
          </p>
        </div>
        {inventory.lowStock.length === 0 ? (
          <Empty icon={Package} text={inventory.totalProducts === 0 ? 'No products yet. Add some on the Products page.' : 'Nothing is running low. Nice.'} />
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left">
              <thead className="text-sm text-slate-600">
                <tr>
                  <th className="p-2 font-medium">Product</th>
                  <th className="p-2 font-medium">SKU</th>
                  <th className="p-2 font-medium">Stock</th>
                  <th className="p-2" />
                </tr>
              </thead>
              <tbody>
                {inventory.lowStock.map((p) => (
                  <tr key={p.productId} className="border-t border-slate-100">
                    <td className="p-2 font-medium">{p.name}</td>
                    <td className="p-2 text-slate-600">{p.sku}</td>
                    <td className="p-2">
                      <StockBadge quantity={p.stockQuantity} />
                    </td>
                    <td className="p-2 text-right">
                      <Link to={`/app/products?edit=${p.productId}`} className="font-semibold text-brand-700 underline" aria-label={`Edit ${p.name}`}>
                        Edit
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function Empty({ icon: Icon, text }: { icon: typeof Package; text: string }) {
  return (
    <div className="flex flex-col items-center py-8 text-center text-slate-500">
      <Icon className="mb-2 h-8 w-8 text-slate-400" />
      <p>{text}</p>
    </div>
  );
}

function TopProducts({ items, money }: { items: AnalyticsSummary['sales']['topProducts']; money: Intl.NumberFormat }) {
  if (items.length === 0) return <Empty icon={ShoppingBag} text="No sales in this period yet." />;
  const max = Math.max(...items.map((i) => i.quantity));
  return (
    <ol className="mt-3 space-y-3">
      {items.map((p) => (
        <li key={p.productId} data-testid="top-product">
          <div className="flex items-baseline justify-between gap-3">
            <span className="truncate font-medium">{p.name}</span>
            <span className="shrink-0 text-sm tabular-nums text-slate-600">
              {p.quantity} sold · {money.format(p.revenue)}
            </span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-slate-100">
            <div className="h-2 rounded-full bg-brand-500" style={{ width: `${(p.quantity / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ol>
  );
}

function Timing({ label, ms }: { label: string; ms: number | null }) {
  const ok = ms !== null && ms <= RESPONSE_TARGET_MS;
  return (
    <div data-testid={`timing-${label}`} data-status={ms === null ? 'none' : ok ? 'ok' : 'slow'}>
      <p className="text-sm font-medium text-slate-600">{label}</p>
      <p className="mt-1 flex items-center gap-2 text-2xl font-bold tabular-nums">
        {formatMs(ms)}
        {ms !== null &&
          (ok ? (
            <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-label="Within target" />
          ) : (
            <AlertTriangle className="h-5 w-5 text-red-600" aria-label="Over target" />
          ))}
      </p>
    </div>
  );
}

function BotCard({ bot }: { bot: AnalyticsSummary['bot'] }) {
  return (
    <div className="card">
      <h2 className="text-lg font-semibold">Bot performance</h2>
      {bot.avgResponseMs === null && bot.fallbackRate === null ? (
        <Empty icon={MessageCircle} text="No bot replies in this period yet." />
      ) : (
        <>
          <div className="mt-3 grid grid-cols-2 gap-4">
            <Timing label="Average" ms={bot.avgResponseMs} />
            <Timing label="p95" ms={bot.p95ResponseMs} />
          </div>
          <p className="mt-2 text-sm text-slate-500">Target: under {RESPONSE_TARGET_MS / 1000} s per message.</p>
          <dl className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-100 pt-4">
            <div>
              <dt className="text-sm font-medium text-slate-600">Fallback replies</dt>
              <dd className="mt-1 text-xl font-bold tabular-nums">{formatPercent(bot.fallbackRate)}</dd>
            </div>
            <div>
              <dt className="text-sm font-medium text-slate-600">Customer messages</dt>
              <dd className="mt-1 text-xl font-bold tabular-nums">{bot.customerMessages}</dd>
            </div>
          </dl>
        </>
      )}
    </div>
  );
}
