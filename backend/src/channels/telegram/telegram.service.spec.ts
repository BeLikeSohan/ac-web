import { Test } from '@nestjs/testing';
import { StorageService } from '../../storage/storage.service';
import { TelegramService } from './telegram.service';

const TOKEN = '123:secret-token';

describe('TelegramService.sendReply', () => {
  const storage = {
    getObject: jest.fn((key: string) =>
      key === 'missing'
        ? Promise.reject(new Error('NoSuchKey'))
        : Promise.resolve({
            body: Buffer.from(`bytes-of-${key}`),
            contentType: 'image/jpeg',
          }),
    ),
  };
  let telegram: TelegramService;
  let fetchMock: jest.SpyInstance;

  const calls = () =>
    fetchMock.mock.calls.map(([url, init]: [string, RequestInit]) => ({
      method: url.split('/').pop(),
      url,
      body: init.body,
    }));

  beforeEach(async () => {
    fetchMock = jest.spyOn(global, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ ok: true, result: {} }), {
          status: 200,
        }),
      ),
    );
    const moduleRef = await Test.createTestingModule({
      providers: [TelegramService, StorageService],
    })
      .overrideProvider(StorageService)
      .useValue(storage)
      .compile();
    telegram = moduleRef.get(TelegramService);
  });

  afterEach(() => {
    fetchMock.mockRestore();
    storage.getObject.mockClear();
  });

  it('sends only the text when there are no images', async () => {
    await telegram.sendReply(TOKEN, 42, { text: 'hi' });
    const [call] = calls();
    expect(calls()).toHaveLength(1);
    expect(call.url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
    expect(JSON.parse(call.body as string)).toEqual({
      chat_id: 42,
      text: 'hi',
    });
  });

  it('uploads one stored image with sendPhoto and the product name as caption', async () => {
    await telegram.sendReply(TOKEN, 42, {
      text: 'We have it',
      images: [
        {
          productId: 'p1',
          productName: 'Blue Panjabi',
          url: 'http://localhost:9000/b/k1.jpg',
          storageKey: 'k1',
        },
      ],
    });
    const [, photo] = calls();
    expect(photo.method).toBe('sendPhoto');
    const form = photo.body as FormData;
    expect(form.get('chat_id')).toBe('42');
    expect(form.get('caption')).toBe('Blue Panjabi');
    const file = form.get('photo') as Blob;
    expect(file).toBeInstanceOf(Blob);
    expect(await file.text()).toBe('bytes-of-k1');
    expect(storage.getObject).toHaveBeenCalledWith('k1');
  });

  it('sends several images as one media group, external URLs as they are', async () => {
    await telegram.sendReply(TOKEN, 42, {
      text: 'Two options',
      images: [
        { productId: 'p1', productName: 'A', url: 'u1', storageKey: 'k1' },
        {
          productId: 'p2',
          productName: 'B',
          url: 'https://cdn.example.com/b.jpg',
        },
      ],
    });
    const [text, group] = calls();
    expect(text.method).toBe('sendMessage');
    expect(group.method).toBe('sendMediaGroup');
    const form = group.body as FormData;
    expect(JSON.parse(form.get('media') as string)).toEqual([
      { type: 'photo', media: 'attach://photo0', caption: 'A' },
      { type: 'photo', media: 'https://cdn.example.com/b.jpg', caption: 'B' },
    ]);
    expect(await (form.get('photo0') as Blob).text()).toBe('bytes-of-k1');
  });

  it('keeps the text delivered when the photos fail', async () => {
    await expect(
      telegram.sendReply(TOKEN, 42, {
        text: 'Still here',
        images: [
          {
            productId: 'p1',
            productName: 'A',
            url: 'u',
            storageKey: 'missing',
          },
        ],
      }),
    ).resolves.toBeUndefined();
    expect(calls().map((c) => c.method)).toEqual(['sendMessage']);
  });

  it('fails when Telegram rejects the text, without the token in the error', async () => {
    fetchMock.mockImplementationOnce(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            ok: false,
            description: 'Bad Request: chat not found',
          }),
          { status: 400 },
        ),
      ),
    );
    const err = await telegram
      .sendReply(TOKEN, 42, { text: 'x' })
      .catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(/sendMessage failed \(400\)/);
    expect((err as Error).message).not.toContain('secret-token');
  });
});
