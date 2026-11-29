import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import cookie from '@fastify/cookie';
import Fastify from 'fastify';
import { buildApp } from '../src/app.js';
import type { Config } from '../src/config.js';
import { createDatabase, login } from '../src/db.js';
import { registerHq } from '../src/hq/routes.js';

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('TEST_DATABASE_URL is required');

test('HQ browser login: bot /hq link only for the owner, one-time session', async () => {
  const db = createDatabase(url);
  const stamp = randomBytes(6).readUIntBE(0, 6);
  const base: Config = { botToken: 'test', databaseUrl: url, sessionSecret: 'isolated-test-secret-only', initDataMaxAgeSeconds: 60, sessionMaxAgeSeconds: 120,
    host: '127.0.0.1', port: 2240, production: true, webhookSecret: 'isolated-webhook-only', publicUrl: 'https://example.test', botUsername: 'test_bot' };
  const owner = await login(db, { id: stamp, first_name: 'HQ owner' }, 3600, base.sessionSecret);
  await login(db, { id: stamp + 1, first_name: 'HQ member' }, 3600, base.sessionSecret);
  const config: Config = { ...base, hq: { ownerUserId: owner.userId, timezone: 'Asia/Ho_Chi_Minh', inProgressLimit: 4, stallDays: 5 } };
  const app = Fastify();
  await app.register(cookie);
  const hq = registerHq(app, config, db, async () => undefined);
  const disabledApp = Fastify();
  await disabledApp.register(cookie);
  const disabled = registerHq(disabledApp, base, db, async () => undefined);
  const sent: { method: string; body: any }[] = [];
  const send = async <T>(_token: string, method: string, body: unknown) => { sent.push({ method, body }); return {} as T; };
  try {
    // only the owner's private chat gets a link; others and a disabled HQ get nothing
    assert.equal(await hq.loginCommand(stamp + 1, send), 'ignored');
    assert.equal(await hq.loginCommand(stamp + 2, send), 'ignored');
    assert.equal(await disabled.loginCommand(stamp, send), 'ignored');
    assert.equal(sent.length, 0);
    assert.equal(await hq.loginCommand(stamp, send), 'sent');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].body.chat_id, stamp);
    const link = sent[0].body.reply_markup.inline_keyboard[0][0].url as string;
    assert.match(link, /^https:\/\/example\.test\/hq\?login=[A-Za-z0-9_-]{43}$/);
    assert.ok(!sent[0].body.text.includes('login='), 'token only in the button, no link preview');
    const token = new URL(link).searchParams.get('login')!;

    assert.equal((await app.inject({ method: 'POST', url: '/api/hq/login', payload: { token: 'x'.repeat(43) } })).statusCode, 401);
    assert.equal((await app.inject({ method: 'POST', url: '/api/hq/login', payload: { token: 42 } })).statusCode, 401);
    const ok = await app.inject({ method: 'POST', url: '/api/hq/login', payload: { token } });
    assert.equal(ok.statusCode, 200, ok.body);
    const session = ok.cookies.find((item) => item.name === 'session');
    assert.ok(session?.value);
    assert.equal(session.httpOnly, true);
    assert.equal(session.secure, true);
    assert.equal(session.sameSite, 'Strict');
    assert.equal(session.maxAge, 120);
    assert.equal((await app.inject({ method: 'POST', url: '/api/hq/login', payload: { token } })).statusCode, 401, 'one-time');

    const overview = await app.inject({ method: 'GET', url: '/api/hq/overview', cookies: { session: session.value } });
    assert.equal(overview.statusCode, 200, overview.body);

    // the bot webhook routes /hq without answering strangers
    const full = buildApp(config, db);
    const webhook = (chatId: number, text: string) => full.inject({ method: 'POST', url: '/api/telegram/webhook',
      headers: { 'x-telegram-bot-api-secret-token': base.webhookSecret },
      payload: { update_id: 1, message: { message_id: 1, chat: { id: chatId, type: 'private' }, text } } });
    const stranger = await webhook(stamp + 1, '/hq');
    assert.equal(stranger.statusCode, 200, stranger.body);
    assert.deepEqual(stranger.json(), { ok: true, delivery: 'ignored' });
    assert.deepEqual((await webhook(stamp + 1, '/hq@other_bot')).json().delivery, undefined, 'another bot command is not ours');
    await full.close();
  } finally {
    await app.close();
    await disabledApp.close();
    await db.end();
  }
});
