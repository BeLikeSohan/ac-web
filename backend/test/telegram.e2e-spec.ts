import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { TelegramPollingService } from '../src/channels/telegram/telegram-polling.service';
import {
  TelegramApiError,
  TelegramService,
  TelegramUpdate,
} from '../src/channels/telegram/telegram.service';
import { ChatService } from '../src/core/chat.service';
import { createTestDb, truncateAll } from './helpers/db';

const TOKEN = '123456789:AAHfakeTokenForTestsOnly_abcdefghijk';
const OTHER_TOKEN = '987654321:AAHanotherFakeTokenForTests_abcdefg';

const msg = (
  update_id: number,
  chatId: number,
  text: string,
  type: 'private' | 'group' = 'private',
): TelegramUpdate => ({
  update_id,
  message: {
    message_id: update_id,
    chat: { id: chatId, type },
    from: { id: chatId, is_bot: false, first_name: 'Rina', last_name: 'K' },
    text,
  },
});

/** Telegram connect/disconnect and long-polling update handling, with Telegram faked. */
describe('Telegram (e2e)', () => {
  const testDb = createTestDb();
  const telegram = {
    getMe: jest.fn(),
    deleteWebhook: jest.fn(),
    getUpdates: jest.fn(),
    sendTyping: jest.fn(),
    sendReply: jest.fn(),
  };
  const chat = { handleIncomingMessage: jest.fn() };
  let app: INestApplication;
  let polling: TelegramPollingService;
  let tokenA: string;
  let tokenB: string;
  let storeA: string;
  let storeB: string;

  const http = () => request(app.getHttpServer());
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const url = (id: string) => `/api/stores/${id}/telegram`;
  const signup = async (email: string) =>
    (
      await http()
        .post('/api/auth/signup')
        .send({ name: 'M', email, password: 'correct-horse' })
        .expect(201)
    ).body.token as string;
  const mkStore = async (t: string, name: string) =>
    (await http().post('/api/stores').set(auth(t)).send({ name }).expect(201))
      .body.id as string;

  beforeAll(async () => {
    await truncateAll(testDb.pool);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(TelegramService)
      .useValue(telegram)
      .overrideProvider(ChatService)
      .useValue(chat)
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api', { exclude: ['health'] });
    await app.init();
    polling = app.get(TelegramPollingService);
    tokenA = await signup('tg-a@example.com');
    tokenB = await signup('tg-b@example.com');
    storeA = await mkStore(tokenA, 'Shop A');
    storeB = await mkStore(tokenB, 'Shop B');
  });

  beforeEach(() => {
    for (const fn of [...Object.values(telegram), chat.handleIncomingMessage]) {
      fn.mockReset();
    }
    telegram.getMe.mockResolvedValue({ id: 1, username: 'shop_a_bot' });
    telegram.deleteWebhook.mockResolvedValue(undefined);
    telegram.sendReply.mockResolvedValue(undefined);
    telegram.sendTyping.mockResolvedValue(undefined);
    chat.handleIncomingMessage.mockResolvedValue({
      text: 'We have polo shirts.',
    });
  });

  afterAll(async () => {
    await app.close();
    await truncateAll(testDb.pool);
    await testDb.pool.end();
  });

  it('connects a bot: checks the token, clears webhooks, never returns the token', async () => {
    const res = await http()
      .post(url(storeA))
      .set(auth(tokenA))
      .send({ bot_token: TOKEN })
      .expect(201);
    expect(res.body).toMatchObject({
      telegram_connected: true,
      telegram_bot_username: 'shop_a_bot',
    });
    expect(JSON.stringify(res.body)).not.toContain(TOKEN);
    expect(telegram.getMe).toHaveBeenCalledWith(TOKEN);
    expect(telegram.deleteWebhook).toHaveBeenCalledWith(TOKEN);
    const { rows } = await testDb.pool.query(
      'SELECT telegram_bot_token, telegram_update_offset FROM stores WHERE id = $1',
      [storeA],
    );
    expect(rows[0]).toEqual({
      telegram_bot_token: TOKEN,
      telegram_update_offset: '0',
    });
    // TELEGRAM_POLLING=false in tests: nothing really polls.
    expect(polling.isPolling(storeA)).toBe(false);
  });

  it('rejects a malformed token and one Telegram refuses (400)', async () => {
    await http()
      .post(url(storeB))
      .set(auth(tokenB))
      .send({ bot_token: 'nope' })
      .expect(400);
    telegram.getMe.mockRejectedValue(new TelegramApiError('Unauthorized', 401));
    const res = await http()
      .post(url(storeB))
      .set(auth(tokenB))
      .send({ bot_token: OTHER_TOKEN })
      .expect(400);
    expect(res.body.error.message).toMatch(/rejected this bot token/);
  });

  it('refuses a bot that is already connected to another store (409)', async () => {
    await http()
      .post(url(storeB))
      .set(auth(tokenB))
      .send({ bot_token: TOKEN })
      .expect(409);
  });

  it('404s for a store of another merchant', async () => {
    await http()
      .post(url(storeA))
      .set(auth(tokenB))
      .send({ bot_token: OTHER_TOKEN })
      .expect(404);
    await http().delete(url(storeA)).set(auth(tokenB)).expect(404);
  });

  it('routes private messages to ChatService as the store that owns the bot, in order per chat', async () => {
    await polling.handleUpdates(storeA, 'Shop A', TOKEN, [
      msg(12, 111, 'L size ache?'),
      msg(11, 111, 'polo shirt?'),
      msg(13, 222, 'hello'),
      msg(14, 333, 'in a group', 'group'),
    ]);

    const calls = chat.handleIncomingMessage.mock.calls.map(
      ([m]) =>
        m as {
          storeId: string;
          channel: string;
          channelUserId: string;
          text: string;
          displayName: string;
        },
    );
    expect(calls).toHaveLength(3);
    expect(
      calls.every((m) => m.storeId === storeA && m.channel === 'telegram'),
    ).toBe(true);
    // Messages of one chat keep their order.
    expect(
      calls.filter((m) => m.channelUserId === '111').map((m) => m.text),
    ).toEqual(['polo shirt?', 'L size ache?']);
    expect(calls[0].displayName).toBe('Rina K');
    expect(telegram.sendReply).toHaveBeenCalledWith(TOKEN, 111, {
      text: 'We have polo shirts.',
    });
  });

  it('answers /start with a welcome, without calling the AI', async () => {
    await polling.handleUpdates(storeA, 'Shop A', TOKEN, [
      msg(20, 5, '/start'),
    ]);
    expect(chat.handleIncomingMessage).not.toHaveBeenCalled();
    const [, , reply] = telegram.sendReply.mock.calls[0] as [
      string,
      number,
      { text: string },
    ];
    expect(reply.text).toMatch(/Welcome to Shop A/);
  });

  it('one failing message does not stop the next one', async () => {
    chat.handleIncomingMessage
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({ text: 'ok' });
    await polling.handleUpdates(storeA, 'Shop A', TOKEN, [
      msg(30, 7, 'hi'),
      msg(31, 7, 'hi again'),
    ]);
    expect(telegram.sendReply).toHaveBeenCalledWith(TOKEN, 7, { text: 'ok' });
  });

  it('disconnects: clears the token and username', async () => {
    const res = await http().delete(url(storeA)).set(auth(tokenA)).expect(200);
    expect(res.body).toMatchObject({
      telegram_connected: false,
      telegram_bot_username: null,
    });
    const { rows } = await testDb.pool.query(
      'SELECT telegram_bot_token FROM stores WHERE id = $1',
      [storeA],
    );
    expect(rows[0].telegram_bot_token).toBeNull();
  });
});
