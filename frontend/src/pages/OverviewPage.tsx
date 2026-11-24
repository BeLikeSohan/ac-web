import { AlertTriangle, ArrowRight, Banknote, CheckCircle2, MessageCircle, Package, Percent, Receipt, ShoppingBag, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { EmptyState, PageHeader } from '../components/Brand';
import { Spinner } from '../components/Spinner';
import { StockBadge } from '../components/StockBadge';
import { useStore } from '../context/StoreContext';
import { RANGE_OPTIONS, useAnalytics, type RangeDays } from '../hooks/useAnalytics';
import { useTheme } from '../lib/theme';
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
      <PageHeader
        title="Overview"
        description="Sales, stock and how your bot is doing."
        actions={
          <div role="group" aria-label="Date range" className="segmented">
            {RANGE_OPTIONS.map((d) => (
              <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)} className="segmented-item">
                {d} days
              </button>
            ))}
          </div>
        }
      />

      {isPending ? (
        <Spinner label="Loading your numbers…" />
      ) : error || !data ? (
        <div className="card mt-6 text-center" role="alert">
          <p className="font-semibold">We could not load the overview.</p>
          <p className="mt-1 text-sm text-slate-500">{error?.message}</p>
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

const KPI_TONES = {
  brand: 'bg-brand-50 text-brand-600 ring-brand-100 dark:text-brand-700',
  emerald: 'bg-emerald-50 text-emerald-600 ring-emerald-100 dark:text-emerald-700',
  amber: 'bg-amber-50 text-amber-600 ring-amber-100 dark:text-amber-700',
  violet: 'bg-violet-50 text-violet-600 ring-violet-100 dark:text-violet-700',
};

function Kpi({ label, value, hint, icon: Icon, tone }: { label: string; value: string; hint?: string; icon: LucideIcon; tone: keyof typeof KPI_TONES }) {
  return (
    <div className="card !p-5" data-testid="kpi">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-slate-500">{label}</p>
        <span className={`flex h-8 w-8 items-center justify-center rounded-lg ring-1 ring-inset ${KPI_TONES[tone]}`}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <p className="mt-2 text-[28px] font-semibold leading-none tracking-tight tabular-nums text-slate-900">{value}</p>
      <p className="mt-2 min-h-4 text-xs text-slate-500">{hint}</p>
    </div>
  );
}

function Summary({ data, money }: { data: AnalyticsSummary; money: Intl.NumberFormat }) {
  const { sales, inventory, bot } = data;
  const noData = sales.totalOrders === 0 && bot.conversations === 0;

  return (
    <div className="mt-6 space-y-6">
      {noData && (
        <div className="flex items-start gap-3 rounded-xl border border-brand-200 bg-brand-50 p-4" data-testid="empty-overview">
          <MessageCircle className="mt-0.5 h-5 w-5 shrink-0 text-brand-600 dark:text-brand-700" />
          <p className="text-sm text-slate-700">
            No orders or conversations in this period yet. Try the bot in the{' '}
            <Link to="/app/playground" className="link underline">
              Playground
            </Link>
            , or pick a longer range.
          </p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Revenue" icon={Banknote} tone="brand" value={money.format(sales.revenue)} hint="Cancelled orders excluded" />
        <Kpi label="Orders" icon={Receipt} tone="emerald" value={String(sales.totalOrders)} />
        <Kpi label="Average order value" icon={ShoppingBag} tone="amber" value={money.format(sales.averageOrderValue)} />
        <Kpi label="Conversion rate" icon={Percent} tone="violet" value={formatPercent(bot.conversionRate)} hint={`${bot.conversations} conversations`} />
      </div>

      <div className="card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="card-title">Orders and revenue per day</h2>
            <p className="card-subtitle">Daily totals for the selected range</p>
          </div>
          {sales.totalOrders > 0 && (
            <p className="flex gap-4 text-xs font-medium text-slate-500">
              <span className="flex items-center gap-1.5">
                <i className="inline-block h-2 w-2 rounded-full bg-emerald-500" /> Orders (left)
              </span>
              <span className="flex items-center gap-1.5">
                <i className="inline-block h-2 w-2 rounded-full bg-brand-500" /> Revenue (right)
              </span>
            </p>
          )}
        </div>
        {sales.totalOrders === 0 ? <Empty icon={ShoppingBag} text="No orders in this period yet." /> : <SalesChart data={sales.ordersByDay} money={money} />}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card">
          <h2 className="card-title">Top products</h2>
          <p className="card-subtitle">By units sold</p>
          <TopProducts items={sales.topProducts} money={money} />
        </div>
        <BotCard bot={bot} />
      </div>

      <div className="card !p-0">
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-6 pt-6">
          <h2 className="card-title">Low stock</h2>
          <p className="text-sm text-slate-500">
            {inventory.outOfStockCount} of {inventory.totalProducts} active products out of stock
          </p>
        </div>
        {inventory.lowStock.length === 0 ? (
          <Empty icon={Package} text={inventory.totalProducts === 0 ? 'No products yet. Add some on the Products page.' : 'Nothing is running low. Nice.'} />
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th className="!pl-6">Product</th>
                  <th>SKU</th>
                  <th>Stock</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {inventory.lowStock.map((p) => (
                  <tr key={p.productId}>
                    <td className="!pl-6 font-medium text-slate-900">{p.name}</td>
                    <td className="font-mono text-xs text-slate-500">{p.sku}</td>
                    <td>
                      <StockBadge quantity={p.stockQuantity} />
                    </td>
                    <td className="!pr-6 text-right">
                      <Link to={`/app/products?edit=${p.productId}`} className="link inline-flex items-center gap-1" aria-label={`Edit ${p.name}`}>
                        Edit <ArrowRight className="h-3.5 w-3.5" />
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

function Empty({ icon, text }: { icon: typeof Package; text: string }) {
  return <EmptyState icon={icon} title={text} />;
}

function SalesChart({ data, money }: { data: AnalyticsSummary['sales']['ordersByDay']; money: Intl.NumberFormat }) {
  const dark = useTheme().theme === 'dark';
  // Recharts draws SVG attributes, so colors are passed as values rather than classes.
  const c = dark
    ? { grid: '#252a36', tick: '#8b93a5', orders: '#34d399', revenue: '#818cf8', tipBg: '#12151d', tipBorder: '#343a49', tipText: '#f1f3f7' }
    : { grid: '#eef1f5', tick: '#64748b', orders: '#10b981', revenue: '#4f46e5', tipBg: '#ffffff', tipBorder: '#e2e8f0', tipText: '#0f172a' };
  const tick = { fontSize: 12, fill: c.tick };
  return (
    <div className="mt-6 h-72" data-testid="sales-chart">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 5, right: 4, bottom: 0, left: -8 }}>
          <defs>
            <linearGradient id="ordersFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={c.orders} stopOpacity={0.3} />
              <stop offset="100%" stopColor={c.orders} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={c.grid} vertical={false} />
          <XAxis dataKey="date" tickFormatter={shortDate} tick={tick} minTickGap={24} axisLine={false} tickLine={false} dy={6} />
          <YAxis yAxisId="orders" allowDecimals={false} tick={tick} width={40} axisLine={false} tickLine={false} />
          <YAxis
            yAxisId="revenue"
            orientation="right"
            tick={tick}
            width={52}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v: number) => (v >= 1000 ? `${v / 1000}k` : String(v))}
          />
          <Tooltip
            cursor={{ stroke: c.tipBorder }}
            contentStyle={{ background: c.tipBg, border: `1px solid ${c.tipBorder}`, borderRadius: 10, boxShadow: '0 10px 30px -10px rgb(15 23 42 / 0.25)', fontSize: 13 }}
            labelStyle={{ color: c.tipText, fontWeight: 600, marginBottom: 4 }}
            itemStyle={{ color: c.tipText }}
            labelFormatter={(l) => shortDate(String(l))}
            formatter={(v, name) => (name === 'Revenue' ? money.format(Number(v)) : v)}
          />
          <Area yAxisId="orders" type="monotone" dataKey="orders" name="Orders" stroke={c.orders} fill="url(#ordersFill)" strokeWidth={2} />
          <Line yAxisId="revenue" type="monotone" dataKey="revenue" name="Revenue" stroke={c.revenue} strokeWidth={2.25} dot={false} activeDot={{ r: 4 }} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function TopProducts({ items, money }: { items: AnalyticsSummary['sales']['topProducts']; money: Intl.NumberFormat }) {
  if (items.length === 0) return <Empty icon={ShoppingBag} text="No sales in this period yet." />;
  const max = Math.max(...items.map((i) => i.quantity));
  return (
    <ol className="mt-5 space-y-4">
      {items.map((p) => (
        <li key={p.productId} data-testid="top-product">
          <div className="flex items-baseline justify-between gap-3">
            <span className="truncate text-sm font-medium text-slate-900">{p.name}</span>
            <span className="shrink-0 text-xs tabular-nums text-slate-500">
              {p.quantity} sold · {money.format(p.revenue)}
            </span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
            <div className="h-2 rounded-full bg-gradient-to-r from-brand-500 to-violet-500" style={{ width: `${(p.quantity / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ol>
  );
}

function Timing({ label, ms }: { label: string; ms: number | null }) {
  const ok = ms !== null && ms <= RESPONSE_TARGET_MS;
  return (
    <div data-testid={`timing-${label}`} data-status={ms === null ? 'none' : ok ? 'ok' : 'slow'} className="rounded-lg bg-slate-50 p-4 ring-1 ring-inset ring-slate-100">
      <p className="text-sm font-medium text-slate-500">{label}</p>
      <p className="mt-1 flex items-center gap-2 text-2xl font-semibold tracking-tight tabular-nums text-slate-900">
        {formatMs(ms)}
        {ms !== null &&
          (ok ? (
            <CheckCircle2 className="h-5 w-5 text-emerald-500" aria-label="Within target" />
          ) : (
            <AlertTriangle className="h-5 w-5 text-red-500" aria-label="Over target" />
          ))}
      </p>
    </div>
  );
}

function BotCard({ bot }: { bot: AnalyticsSummary['bot'] }) {
  return (
    <div className="card">
      <h2 className="card-title">Bot performance</h2>
      <p className="card-subtitle">Response time per message</p>
      {bot.avgResponseMs === null && bot.fallbackRate === null ? (
        <Empty icon={MessageCircle} text="No bot replies in this period yet." />
      ) : (
        <>
          <div className="mt-5 grid grid-cols-2 gap-3">
            <Timing label="Average" ms={bot.avgResponseMs} />
            <Timing label="p95" ms={bot.p95ResponseMs} />
          </div>
          <p className="mt-3 text-xs text-slate-500">Target: under {RESPONSE_TARGET_MS / 1000} s per message.</p>
          <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-slate-100 pt-5">
            <div>
              <dt className="text-sm font-medium text-slate-500">Fallback replies</dt>
              <dd className="mt-1 text-xl font-semibold tracking-tight tabular-nums text-slate-900">{formatPercent(bot.fallbackRate)}</dd>
            </div>
            <div>
              <dt className="text-sm font-medium text-slate-500">Customer messages</dt>
              <dd className="mt-1 text-xl font-semibold tracking-tight tabular-nums text-slate-900">{bot.customerMessages}</dd>
            </div>
          </dl>
        </>
      )}
    </div>
  );
}
