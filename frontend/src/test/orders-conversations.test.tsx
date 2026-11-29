import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../context/ToastContext';
import { Transcript } from '../components/Transcript';
import type { ChatMessage } from '../lib/types';
import { PlaygroundPage } from '../pages/PlaygroundPage';
import { StatusButtons } from '../pages/OrderDrawer';

vi.mock('../context/StoreContext', () => ({
  useStore: () => ({ store: { id: 's1', name: 'Shop', currency: 'BDT' } }),
}));

function jsonResponse(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
}

describe('order status buttons', () => {
  const labels = () => screen.queryAllByRole('button').map((b) => b.textContent);

  it.each([
    ['confirmed', ['Mark as shipped', 'Cancel order']],
    ['shipped', ['Mark as delivered', 'Cancel order']],
    ['delivered', []],
    ['cancelled', []],
    ['pending', []],
  ] as const)('%s shows only the allowed transitions', (status, expected) => {
    render(<StatusButtons status={status} onPick={() => {}} />);
    expect(labels()).toEqual(expected);
  });

  it('reports the picked status', async () => {
    const onPick = vi.fn();
    render(<StatusButtons status="confirmed" onPick={onPick} />);
    await userEvent.click(screen.getByRole('button', { name: 'Mark as shipped' }));
    expect(onPick).toHaveBeenCalledWith('shipped');
  });
});

describe('transcript', () => {
  const messages: ChatMessage[] = [
    { id: 'm1', role: 'customer', content: 'blue panjabi ache?', created_at: '2026-01-01T10:00:00Z', metadata: null },
    {
      id: 'm2',
      role: 'assistant',
      content: 'Yes, we have it.',
      created_at: '2026-01-01T10:00:02Z',
      metadata: {
        retrieved: [{ id: 'p1', name: 'Blue Panjabi', similarity: 0.87 }],
        timings: { retrievalMs: 40, llmMs: 900, totalMs: 950 },
        intent: 'browse',
        state: 'browsing',
        order_number: null,
      },
    },
  ];

  it('puts customer messages on the left and bot messages on the right', () => {
    render(<Transcript messages={messages} showDetails={false} />);
    const customer = screen.getByText('blue panjabi ache?').closest('li')!;
    const bot = screen.getByText('Yes, we have it.').closest('li')!;
    expect(customer).toHaveAttribute('data-role', 'customer');
    expect(customer.className).toContain('items-start');
    expect(bot).toHaveAttribute('data-role', 'assistant');
    expect(bot.className).toContain('items-end');
    expect(screen.queryByTestId('ai-details')).not.toBeInTheDocument();
  });

  it('shows retrieved products, similarity, intent and response time under bot messages only when asked', () => {
    render(<Transcript messages={messages} showDetails />);
    const details = screen.getByTestId('ai-details');
    expect(within(details).getByText(/Blue Panjabi — similarity 0.87/)).toBeInTheDocument();
    expect(within(details).getByText('browse')).toBeInTheDocument();
    expect(within(details).getByText('950 ms')).toBeInTheDocument();
    expect(screen.getAllByTestId('ai-details')).toHaveLength(1);
  });
});

describe('playground', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  const reply = {
    reply: 'We have Blue Panjabi for 1200 BDT.',
    debug: {
      retrieved: [{ id: 'p1', name: 'Blue Panjabi', similarity: 0.91 }],
      timings: { retrievalMs: 30, llmMs: 700, totalMs: 760 },
      intent: 'browse',
      state: 'browsing',
    },
    draft: { state: 'collecting_order', product_name: 'Blue Panjabi', quantity: 2, size: null, color: null, customer_name: null, phone: null, address: null },
  };

  /** Chat requests only (the page also loads its history list). */
  const chatCalls = () => fetchMock.mock.calls.filter(([u]) => String(u).includes('/playground/chat'));

  function renderPage() {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <PlaygroundPage />
        </ToastProvider>
      </QueryClientProvider>,
    );
  }

  it('sends a message, then renders the reply, debug panel and order draft', async () => {
    fetchMock.mockImplementation(() => jsonResponse(reply));
    renderPage();
    await userEvent.type(screen.getByLabelText('Message'), 'blue panjabi?');
    await userEvent.click(screen.getByRole('button', { name: /Send/ }));

    expect(await screen.findByText('We have Blue Panjabi for 1200 BDT.')).toBeInTheDocument();
    const [url, init] = chatCalls()[0];
    expect(url).toContain('/api/stores/s1/playground/chat');
    const body = JSON.parse(init.body);
    expect(body.text).toBe('blue panjabi?');
    expect(body.sessionId).toMatch(/^[\w-]+$/);

    const debug = screen.getByRole('complementary', { name: 'Debug panel' });
    expect(within(debug).getByText(/Blue Panjabi — 0.91/)).toBeInTheDocument();
    expect(within(debug).getByText(/total 760 ms/)).toBeInTheDocument();
    expect(within(screen.getByTestId('order-draft')).getByText('Blue Panjabi')).toBeInTheDocument();
  });

  it('New conversation clears the chat and uses a new session id', async () => {
    fetchMock.mockImplementation(() => jsonResponse(reply));
    renderPage();
    await userEvent.type(screen.getByLabelText('Message'), 'hi');
    await userEvent.click(screen.getByRole('button', { name: /Send/ }));
    await screen.findByText('We have Blue Panjabi for 1200 BDT.');
    const first = JSON.parse(chatCalls()[0][1].body).sessionId;

    await userEvent.click(screen.getByRole('button', { name: /New conversation/ }));
    expect(screen.queryByText('We have Blue Panjabi for 1200 BDT.')).not.toBeInTheDocument();
    expect(screen.queryByTestId('order-draft')).not.toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Message'), 'again');
    await userEvent.click(screen.getByRole('button', { name: /Send/ }));
    await screen.findByText('We have Blue Panjabi for 1200 BDT.');
    expect(JSON.parse(chatCalls()[1][1].body).sessionId).not.toBe(first);
  });
});
