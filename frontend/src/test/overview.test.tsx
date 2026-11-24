import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rangeFor } from '../hooks/useAnalytics';
import type { AnalyticsSummary } from '../lib/types';
import { formatMs, formatPercent, OverviewPage } from '../pages/OverviewPage';

vi.mock('../context/StoreContext', () => ({
  useStore: () => ({ store: { id: 's1', name: 'Shop', currency: 'BDT' } }),
}));
// jsdom has no layout, so recharts' ResponsiveContainer would render nothing anyway.
vi.mock('recharts', async (orig) => {
  const mod = await orig<typeof import('recharts')>();
  return { ...mod, ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div> };
});

const summary = (over: Partial<AnalyticsSummary> = {}): AnalyticsSummary => ({
  from: '2026-03-01',
  to: '2026-03-30',
  timezone: 'Asia/Dhaka',
  sales: {
    totalOrders: 3,
    revenue: 3600,
    averageOrderValue: 1200,
    ordersByDay: [{ date: '2026-03-01', orders: 3, revenue: 3600 }],
    topProducts: [
      { productId: 'p3', name: 'Hat', quantity: 4, revenue: 2100 },
      { productId: 'p1', name: 'Blue Panjabi', quantity: 3, revenue: 1500 },
    ],
  },
  inventory: { lowStock: [{ productId: 'p2', name: 'Red Saree', sku: 'SR-1', stockQuantity: 0 }], outOfStockCount: 1, totalProducts: 5 },
  bot: { conversations: 3, customerMessages: 4, conversionRate: 0.6667, avgResponseMs: 1800, p95ResponseMs: 3850, fallbackRate: 0.3333 },
  ...over,
});

const empty = summary({
  sales: { totalOrders: 0, revenue: 0, averageOrderValue: 0, ordersByDay: [], topProducts: [] },
  inventory: { lowStock: [], outOfStockCount: 0, totalProducts: 0 },
  bot: { conversations: 0, customerMessages: 0, conversionRate: null, avgResponseMs: null, p95ResponseMs: null, fallbackRate: null },
});

function mockApi(body: AnalyticsSummary) {
  const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <OverviewPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('overview helpers', () => {
  it('formats percentages and durations', () => {
    expect(formatPercent(0.6667)).toBe('66.7%');
    expect(formatPercent(null)).toBe('—');
    expect(formatMs(850)).toBe('850 ms');
    expect(formatMs(2500)).toBe('2.50 s');
    expect(formatMs(null)).toBe('—');
  });

  it('builds inclusive Dhaka date ranges', () => {
    // 20:00 UTC on Mar 31 is already Apr 1 in Dhaka.
    expect(rangeFor(7, new Date('2026-03-31T20:00:00Z'))).toEqual({ from: '2026-03-26', to: '2026-04-01' });
    expect(rangeFor(30, new Date('2026-03-31T10:00:00Z'))).toEqual({ from: '2026-03-02', to: '2026-03-31' });
  });
});

describe('overview page', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it('shows KPIs, top products, low stock with an edit link, and bot performance', async () => {
    mockApi(summary());
    renderPage();
    const kpis = await screen.findAllByTestId('kpi');
    expect(kpis).toHaveLength(4);
    expect(kpis[0]).toHaveTextContent('Revenue');
    expect(kpis[0]).toHaveTextContent('3,600');
    expect(kpis[1]).toHaveTextContent('3');
    expect(kpis[2]).toHaveTextContent('1,200');
    expect(kpis[3]).toHaveTextContent('66.7%');

    const top = screen.getAllByTestId('top-product');
    expect(top[0]).toHaveTextContent('Hat');
    expect(top[0]).toHaveTextContent('4 sold');
    expect(top[1]).toHaveTextContent('Blue Panjabi');

    expect(screen.getByRole('link', { name: 'Edit Red Saree' })).toHaveAttribute('href', '/app/products?edit=p2');
    expect(screen.getByTestId('sales-chart')).toBeInTheDocument();
    expect(screen.queryByTestId('empty-overview')).not.toBeInTheDocument();
  });

  it('marks response times green within 2.5 s and red above it', async () => {
    mockApi(summary());
    renderPage();
    const avg = await screen.findByTestId('timing-Average');
    expect(avg).toHaveAttribute('data-status', 'ok');
    expect(within(avg).getByLabelText('Within target')).toBeInTheDocument();
    const p95 = screen.getByTestId('timing-p95');
    expect(p95).toHaveAttribute('data-status', 'slow');
    expect(within(p95).getByLabelText('Over target')).toBeInTheDocument();
    expect(screen.getByText('33.3%')).toBeInTheDocument();
  });

  it('shows empty states when there is no data yet', async () => {
    mockApi(empty);
    renderPage();
    expect(await screen.findByTestId('empty-overview')).toBeInTheDocument();
    expect(screen.getByText('No orders in this period yet.')).toBeInTheDocument();
    expect(screen.getByText('No sales in this period yet.')).toBeInTheDocument();
    expect(screen.getByText('No bot replies in this period yet.')).toBeInTheDocument();
    expect(screen.getByText(/No products yet/)).toBeInTheDocument();
    expect(screen.queryByTestId('sales-chart')).not.toBeInTheDocument();
  });

  it('requests the selected range', async () => {
    const fetchMock = mockApi(summary());
    renderPage();
    await screen.findAllByTestId('kpi');
    const urlOf = (i: number) => String((fetchMock.mock.calls as unknown as [string][])[i][0]);
    const span = (url: string) => {
      const q = new URL(url).searchParams;
      return (Date.parse(q.get('to')!) - Date.parse(q.get('from')!)) / 86_400_000 + 1;
    };
    expect(span(urlOf(0))).toBe(30);
    expect(screen.getByRole('button', { name: '30 days' })).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(screen.getByRole('button', { name: '90 days' }));
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(1));
    expect(span(urlOf(fetchMock.mock.calls.length - 1))).toBe(90);
    expect(screen.getByRole('button', { name: '90 days' })).toHaveAttribute('aria-pressed', 'true');
  });
});
