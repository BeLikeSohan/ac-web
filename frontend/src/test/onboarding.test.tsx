import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { StoreProvider } from '../context/StoreContext';
import { ToastProvider } from '../context/ToastContext';
import { PREPARE_MS, SUCCESS_MS } from '../pages/onboarding/FinishStep';
import { OnboardingPage } from '../pages/onboarding/OnboardingPage';
import type { Store } from '../lib/types';

const STORE: Store = { id: 's1', name: 'Dhaka Threads', slug: 'dhaka-threads', currency: 'BDT', bot_persona: null, telegram_connected: false };

function renderOnboarding() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/onboarding']}>
        <ToastProvider>
          <AuthProvider>
            <Routes>
              <Route
                path="/onboarding"
                element={
                  <StoreProvider>
                    <OnboardingPage />
                  </StoreProvider>
                }
              />
              <Route path="/app" element={<div>Dashboard home</div>} />
            </Routes>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

describe('onboarding', () => {
  const fetchMock = vi.fn();
  const calls = () => fetchMock.mock.calls.map(([url, init]) => `${(init as RequestInit | undefined)?.method ?? 'GET'} ${new URL(url as string).pathname}`);
  const bodyOf = (path: string) => {
    const call = fetchMock.mock.calls.find(([url, init]) => new URL(url as string).pathname === path && (init as RequestInit).method === 'POST');
    const body = (call?.[1] as RequestInit | undefined)?.body;
    return typeof body === 'string' ? (JSON.parse(body) as unknown) : undefined;
  };

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('walks through shop, products, Telegram and the ready screen, then opens the dashboard', async () => {
    let productN = 0;
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const path = new URL(url).pathname;
      const method = init?.method ?? 'GET';
      if (method === 'GET' && path === '/api/stores') return json([]);
      if (method === 'POST' && path === '/api/stores') return json(STORE, 201);
      if (method === 'POST' && path === '/api/stores/s1/products') {
        const body = JSON.parse(init!.body as string) as { name: string };
        return json({ id: `p${++productN}`, ...body }, 201);
      }
      if (method === 'POST' && path === '/api/stores/s1/telegram') return json({ ...STORE, telegram_connected: true, telegram_bot_username: 'dhaka_bot' });
      return json({ error: { message: `unexpected ${method} ${path}` } }, 500);
    });
    const user = userEvent.setup();
    renderOnboarding();

    // Step 1: shop
    expect(await screen.findByRole('heading', { name: 'Create your shop' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Shop name'), 'Dhaka Threads');
    await user.click(screen.getByRole('button', { name: 'Create shop' }));

    // Step 2: products (manual)
    expect(await screen.findByRole('heading', { name: 'Add your products' })).toBeInTheDocument();
    expect(bodyOf('/api/stores')).toEqual({ name: 'Dhaka Threads', currency: 'BDT' });
    expect(screen.getByRole('button', { name: 'Skip for now' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Product name'), 'Cotton Panjabi');
    await user.type(screen.getByLabelText('SKU'), 'PJ-001');
    await user.type(screen.getByLabelText('Price (BDT)'), '1450');
    await user.click(screen.getByRole('button', { name: 'Add product' }));
    expect(await screen.findByText('1 product added')).toBeInTheDocument();
    expect(bodyOf('/api/stores/s1/products')).toEqual({ name: 'Cotton Panjabi', sku: 'PJ-001', price: 1450, stock_quantity: 0, category: null });

    // Step 2: products (CSV)
    await user.click(screen.getByRole('tab', { name: 'Import CSV' }));
    const csv = new File(['name,sku,price,stock,colors,tags,material\nSaree,SR-1,5200,3,Red; Gold,শাড়ি,Silk\nCap,CP-1,0,1,,,\n'], 'p.csv', {
      type: 'text/csv',
    });
    await user.upload(screen.getByLabelText('CSV file'), csv);
    expect(await screen.findByText('1 row(s) will be skipped')).toBeInTheDocument();
    expect(screen.getByText('Red, Gold')).toBeInTheDocument(); // preview shows the details
    await user.click(screen.getByRole('button', { name: 'Import 1 product' }));
    expect(await screen.findByText('2 products added')).toBeInTheDocument();
    const csvPost = fetchMock.mock.calls.filter(([url]) => new URL(url as string).pathname === '/api/stores/s1/products')[1]!;
    expect(JSON.parse((csvPost[1] as RequestInit).body as string)).toEqual({
      name: 'Saree',
      sku: 'SR-1',
      price: 5200,
      stock_quantity: 3,
      category: null,
      description: null,
      attributes: { colors: ['Red', 'Gold'], tags: ['শাড়ি'], material: 'Silk' },
    });
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    // Step 3: Telegram
    expect(await screen.findByRole('heading', { name: 'Connect a chat channel' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Bot token'), '123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    await user.click(screen.getByRole('button', { name: 'Connect Telegram' }));
    expect(await screen.findByText('Customers can now message @dhaka_bot')).toBeInTheDocument();

    // Step 4: getting ready -> success -> dashboard
    vi.useFakeTimers();
    act(() => screen.getByRole('button', { name: 'Continue' }).click());
    expect(screen.getByText('Getting everything ready…')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(PREPARE_MS - 1));
    expect(screen.queryByText('You’re all set!')).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByText('You’re all set!')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(SUCCESS_MS));
    expect(screen.getByText('Dashboard home')).toBeInTheDocument();

    expect(calls()).toEqual([
      'GET /api/stores',
      'POST /api/stores',
      'POST /api/stores/s1/products',
      'POST /api/stores/s1/products',
      'POST /api/stores/s1/telegram',
    ]);
  });

  it('connects WhatsApp after validating the form, without calling the backend', async () => {
    fetchMock.mockImplementation(() => json([STORE]));
    const user = userEvent.setup();
    renderOnboarding();

    await user.click(await screen.findByRole('button', { name: 'Skip for now' }));
    await user.click(await screen.findByRole('radio', { name: /WhatsApp/ }));
    await user.click(screen.getByRole('button', { name: 'Connect WhatsApp' }));
    expect(await screen.findByText('Enter the number with country code, e.g. +8801712345678')).toBeInTheDocument();
    expect(screen.getByText('Paste the access token from your Meta app')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Business phone number'), '880 1712-345678');
    await user.type(screen.getByLabelText('Phone number ID'), '109876543210987');
    await user.type(screen.getByLabelText('Access token'), 'EAAGabcdefghijklmnopqrstuvwxyz');
    await user.click(screen.getByRole('button', { name: 'Connect WhatsApp' }));
    expect(await screen.findByText('Customers can now message +8801712345678 on WhatsApp', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1); // only GET /api/stores
  });

  it('lets a merchant skip products and channels', async () => {
    fetchMock.mockImplementation(() => json([STORE]));
    const user = userEvent.setup();
    renderOnboarding();

    // Already has a shop, so setup resumes at products.
    expect(await screen.findByRole('heading', { name: 'Add your products' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Skip for now' }));
    expect(await screen.findByRole('heading', { name: 'Connect a chat channel' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Skip for now' }));
    expect(screen.getByText('Getting everything ready…')).toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });
});
