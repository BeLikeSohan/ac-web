import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StockBadge, stockLevel } from '../components/StockBadge';
import { TelegramCard } from '../components/TelegramCard';
import { ToastProvider } from '../context/ToastContext';
import { toQueryString } from '../hooks/useProducts';
import { productFormSchema } from '../lib/schemas';
import { ProductDrawer } from '../pages/ProductDrawer';

const valid = {
  name: 'Cotton Panjabi',
  sku: 'PJ-1',
  category: '',
  price: '1200',
  stock: '3',
  description: '',
  image_url: '',
  sizes: [],
  colors: [],
  tags: [],
};

function jsonResponse(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
}

describe('product form schema', () => {
  it('accepts valid values', () => {
    expect(productFormSchema.safeParse(valid).success).toBe(true);
    expect(productFormSchema.safeParse({ ...valid, stock: '0' }).success).toBe(true);
  });

  it.each(['0', '-5', '', 'abc'])('rejects price %j', (price) => {
    expect(productFormSchema.safeParse({ ...valid, price }).success).toBe(false);
  });

  it.each(['-1', '', '1.5'])('rejects stock %j', (stock) => {
    expect(productFormSchema.safeParse({ ...valid, stock }).success).toBe(false);
  });
});

describe('product drawer validation', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  function renderDrawer() {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <ProductDrawer storeId="s1" currency="BDT" categories={['Shirts']} onClose={() => {}} />
        </ToastProvider>
      </QueryClientProvider>,
    );
  }

  it('shows price and stock errors and does not call the API', async () => {
    renderDrawer();
    await userEvent.type(screen.getByLabelText('Name'), 'Shirt');
    await userEvent.type(screen.getByLabelText('SKU'), 'SH-1');
    await userEvent.type(screen.getByLabelText('Price (BDT)'), '0');
    await userEvent.clear(screen.getByLabelText('Stock'));
    await userEvent.type(screen.getByLabelText('Stock'), '-2');
    await userEvent.click(screen.getByRole('button', { name: 'Add product' }));

    expect(await screen.findByText('Price must be greater than 0')).toBeInTheDocument();
    expect(screen.getByText(/Stock must be 0 or more/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('submits a valid product with numbers and tag attributes', async () => {
    fetchMock.mockImplementation(() => jsonResponse({ id: 'p1' }, 201));
    renderDrawer();
    await userEvent.type(screen.getByLabelText('Name'), 'Shirt');
    await userEvent.type(screen.getByLabelText('SKU'), 'SH-1');
    await userEvent.type(screen.getByLabelText('Price (BDT)'), '499.5');
    await userEvent.type(screen.getByLabelText('Tags'), 'shirt, শার্ট{Enter}');
    await userEvent.click(screen.getByRole('button', { name: 'Add product' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/api/stores/s1/products');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toMatchObject({
      name: 'Shirt',
      price: 499.5,
      stock_quantity: 0,
      attributes: { tags: ['shirt', 'শার্ট'] },
    });
  });
});

describe('stock badge', () => {
  it('maps quantity to level', () => {
    expect(stockLevel(0)).toBe('out');
    expect(stockLevel(1)).toBe('low');
    expect(stockLevel(5)).toBe('low');
    expect(stockLevel(6)).toBe('ok');
  });

  it('is red at 0, amber at <= 5, neutral above', () => {
    const { rerender } = render(<StockBadge quantity={0} />);
    expect(screen.getByText('0')).toHaveClass('bg-red-100');
    rerender(<StockBadge quantity={5} />);
    expect(screen.getByText('5')).toHaveClass('bg-amber-100');
    rerender(<StockBadge quantity={6} />);
    expect(screen.getByText('6')).not.toHaveClass('bg-red-100', 'bg-amber-100');
  });
});

describe('product list query params', () => {
  it('maps filters and skips empty ones', () => {
    const base = { page: 2, pageSize: 20, q: ' shirt ', category: '', inStock: 'true' as const, sort: 'price' as const, order: 'asc' as const };
    const p = new URLSearchParams(toQueryString(base));
    expect(Object.fromEntries(p)).toEqual({ page: '2', pageSize: '20', q: 'shirt', inStock: 'true', sort: 'price', order: 'asc' });
  });
});

describe('TelegramCard', () => {
  const noop = () => {};

  it('shows the bot username when connected, with a disconnect button and no connect form', () => {
    render(<TelegramCard connected botUsername="rina_shop_bot" onConnect={noop} onDisconnect={noop} />);
    expect(screen.getByTestId('telegram-status')).toHaveTextContent('Connected');
    expect(screen.getByText('Customers can message @rina_shop_bot')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Disconnect' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Bot token')).not.toBeInTheDocument();
  });

  it('shows the connect form with BotFather steps when not connected', () => {
    render(<TelegramCard connected={false} onConnect={noop} onDisconnect={noop} />);
    expect(screen.getByTestId('telegram-status')).toHaveTextContent('Not connected');
    expect(screen.getByLabelText('Bot token')).toBeInTheDocument();
    expect(screen.getByText(/@BotFather/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Disconnect' })).not.toBeInTheDocument();
  });

  it('rejects a malformed token, accepts a valid one', async () => {
    const onConnect = vi.fn();
    render(<TelegramCard connected={false} onConnect={onConnect} onDisconnect={noop} />);
    await userEvent.type(screen.getByLabelText('Bot token'), 'nope');
    await userEvent.click(screen.getByRole('button', { name: 'Connect Telegram' }));
    expect(await screen.findByText(/does not look like a bot token/)).toBeInTheDocument();
    expect(onConnect).not.toHaveBeenCalled();

    await userEvent.clear(screen.getByLabelText('Bot token'));
    await userEvent.type(screen.getByLabelText('Bot token'), '123456789:ABCdefGhIJKlmNoPQRsTUVwxyz');
    await userEvent.click(screen.getByRole('button', { name: 'Connect Telegram' }));
    await waitFor(() => expect(onConnect).toHaveBeenCalledWith('123456789:ABCdefGhIJKlmNoPQRsTUVwxyz'));
  });

  it('asks for confirmation before disconnecting', async () => {
    const onDisconnect = vi.fn();
    render(<TelegramCard connected botUsername="x_bot" onConnect={noop} onDisconnect={onDisconnect} />);
    await userEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(onDisconnect).not.toHaveBeenCalled();
    const dialog = screen.getByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Disconnect' }));
    expect(onDisconnect).toHaveBeenCalledTimes(1);
  });
});
