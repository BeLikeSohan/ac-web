import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkFiles, MAX_IMAGE_BYTES } from '../components/ImagePicker';
import { ToastProvider } from '../context/ToastContext';
import type { PlaygroundReply, Product } from '../lib/types';
import { PlaygroundPage } from '../pages/PlaygroundPage';
import { ProductDrawer } from '../pages/ProductDrawer';

vi.mock('../context/StoreContext', () => ({
  useStore: () => ({ store: { id: 's1', name: 'Shop', currency: 'BDT' } }),
}));

function jsonResponse(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
}

const file = (name: string, type: string, size = 10) => new File([new Uint8Array(size)], name, { type });

function wrap(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false }, queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>{ui}</ToastProvider>
    </QueryClientProvider>,
  );
}

const product: Product = {
  id: 'p1',
  name: 'Cotton Panjabi',
  description: null,
  category: null,
  price: 1200,
  sku: 'PJ-1',
  stock_quantity: 3,
  attributes: null,
  image_url: 'http://img/1.jpg',
  images: [
    { id: 'i1', url: 'http://img/1.jpg', content_type: 'image/jpeg', size_bytes: 10, position: 0 },
    { id: 'i2', url: 'http://img/2.jpg', content_type: 'image/jpeg', size_bytes: 10, position: 1 },
  ],
  is_active: true,
  embedding_status: 'ready',
};

describe('checkFiles', () => {
  it('keeps jpeg/png/webp within size and room, and explains the rest', () => {
    const { ok, problems } = checkFiles(
      [
        file('a.jpg', 'image/jpeg'),
        file('b.gif', 'image/gif'),
        file('c.png', 'image/png', MAX_IMAGE_BYTES + 1),
        file('d.webp', 'image/webp'),
        file('e.png', 'image/png'),
      ],
      2,
    );
    expect(ok.map((f) => f.name)).toEqual(['a.jpg', 'd.webp']);
    expect(problems).toEqual([
      'b.gif: use a JPEG, PNG or WebP image',
      'c.png: larger than 5 MB',
      'e.png: a product can have at most 8 images',
    ]);
  });
});

describe('product drawer images', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    // jsdom has no object URLs.
    let n = 0;
    URL.createObjectURL = () => `blob:preview-${++n}`;
    URL.revokeObjectURL = () => {};
  });
  afterEach(() => vi.unstubAllGlobals());

  it('previews picked images and uploads them after creating the product', async () => {
    fetchMock.mockImplementation(() => jsonResponse({ ...product, id: 'new1', images: [] }, 201));
    wrap(<ProductDrawer storeId="s1" currency="BDT" categories={[]} onClose={() => {}} />);
    await userEvent.type(screen.getByLabelText('Name'), 'Shirt');
    await userEvent.type(screen.getByLabelText('SKU'), 'SH-1');
    await userEvent.type(screen.getByLabelText('Price (BDT)'), '500');

    const input = screen.getByLabelText('Images');
    await userEvent.upload(input, [file('front.png', 'image/png'), file('back.webp', 'image/webp')]);
    const grid = screen.getByRole('list', { name: 'Product images' });
    expect(within(grid).getByAltText('front.png')).toHaveAttribute('src', 'blob:preview-1');
    expect(within(grid).getByAltText('back.webp')).toBeInTheDocument();

    // Removing a picked image before saving drops it from the upload.
    await userEvent.upload(input, file('oops.jpg', 'image/jpeg'));
    await userEvent.click(screen.getByRole('button', { name: 'Remove oops.jpg' }));

    await userEvent.click(screen.getByRole('button', { name: 'Add product' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    const [createUrl, createInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(createUrl).toMatch(/\/api\/stores\/s1\/products$/);
    expect(JSON.parse(createInit.body as string)).not.toHaveProperty('image_url');

    const [uploadUrl, uploadInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(uploadUrl).toMatch(/\/api\/stores\/s1\/products\/new1\/images$/);
    expect(uploadInit.method).toBe('POST');
    const form = uploadInit.body as FormData;
    expect((form.getAll('images') as File[]).map((f) => f.name)).toEqual(['front.png', 'back.webp']);
    // The browser must set the multipart boundary itself.
    expect((uploadInit.headers as Record<string, string>)['Content-Type']).toBeUndefined();
  });

  it('rejects unsupported files without uploading anything', async () => {
    wrap(<ProductDrawer storeId="s1" currency="BDT" categories={[]} onClose={() => {}} />);
    await userEvent.upload(screen.getByLabelText('Images'), file('anim.gif', 'image/gif'), { applyAccept: false });
    expect(await screen.findByText('anim.gif: use a JPEG, PNG or WebP image')).toBeInTheDocument();
    expect(screen.queryByAltText('anim.gif')).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows existing images and deletes the removed ones on save', async () => {
    fetchMock.mockImplementation(() => jsonResponse(product));
    wrap(<ProductDrawer storeId="s1" currency="BDT" categories={[]} product={product} onClose={() => {}} />);
    const grid = screen.getByRole('list', { name: 'Product images' });
    expect(within(grid).getByAltText('Image 1')).toHaveAttribute('src', 'http://img/1.jpg');

    await userEvent.click(screen.getByRole('button', { name: 'Remove Image 1' }));
    expect(within(grid).queryByAltText('Image 2')).not.toBeInTheDocument(); // the kept one is now "Image 1"
    expect(within(grid).getByAltText('Image 1')).toHaveAttribute('src', 'http://img/2.jpg');

    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect((fetchMock.mock.calls[0][1] as RequestInit).method).toBe('PATCH');
    const [delUrl, delInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(delUrl).toMatch(/\/api\/stores\/s1\/products\/p1\/images\/i1$/);
    expect(delInit.method).toBe('DELETE');
  });
});

describe('playground reply images', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('shows the product photos the bot sent under its reply', async () => {
    const reply: PlaygroundReply = {
      reply: 'We have Blue Panjabi and Red Saree.',
      images: [
        { product_id: 'p1', product_name: 'Blue Panjabi', url: 'http://img/p1.jpg' },
        { product_id: 'p2', product_name: 'Red Saree', url: 'http://img/p2.jpg' },
      ],
      debug: null,
      draft: null,
    };
    fetchMock.mockImplementation(() => jsonResponse(reply));
    wrap(<PlaygroundPage />);
    await userEvent.type(screen.getByLabelText('Message'), 'panjabi?');
    await userEvent.click(screen.getByRole('button', { name: /Send/ }));

    const photos = await screen.findByRole('list', { name: 'Product photos' });
    expect(within(photos).getByAltText('Blue Panjabi')).toHaveAttribute('src', 'http://img/p1.jpg');
    expect(within(photos).getByAltText('Red Saree')).toHaveAttribute('src', 'http://img/p2.jpg');
    expect(within(photos).getByText('Red Saree')).toBeInTheDocument();
  });
});
