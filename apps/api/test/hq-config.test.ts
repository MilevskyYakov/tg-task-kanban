import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config.js';
import { parseAction } from '../src/hq/routes.js';

const base = { BOT_TOKEN: 'synthetic', DATABASE_URL: 'synthetic', SESSION_SECRET: 's'.repeat(32), WEBHOOK_SECRET: 'w'.repeat(32) };

test('HQ env is optional, lenient and never breaks startup', () => {
  const original = process.env;
  try {
    process.env = { ...base };
    assert.deepEqual(loadConfig().hq, { ownerUserId: undefined, vaultPath: undefined, timezone: 'Asia/Ho_Chi_Minh', inProgressLimit: 4, stallDays: 5 });
    process.env = { ...base, HQ_OWNER_USER_ID: ' 42 ', HQ_VAULT_PATH: '/vault', HQ_TIMEZONE: 'Europe/Moscow', HQ_IN_PROGRESS_LIMIT: '6', HQ_STALL_DAYS: '3' };
    assert.deepEqual(loadConfig().hq, { ownerUserId: '42', vaultPath: '/vault', timezone: 'Europe/Moscow', inProgressLimit: 6, stallDays: 3 });
    process.env = { ...base, HQ_OWNER_USER_ID: 'abc', HQ_TIMEZONE: 'Mars/Base', HQ_IN_PROGRESS_LIMIT: '-1', HQ_STALL_DAYS: 'x' };
    assert.deepEqual(loadConfig().hq, { ownerUserId: undefined, vaultPath: undefined, timezone: 'Asia/Ho_Chi_Minh', inProgressLimit: 4, stallDays: 5 });
  } finally { process.env = original; }
});

test('action input is validated strictly', () => {
  assert.deepEqual(parseAction({ action: 'start', version: '3' }), { action: 'start', version: '3' });
  assert.deepEqual(parseAction({ action: 'reschedule', version: '3', date: '2026-12-01' }), { action: 'reschedule', version: '3', date: '2026-12-01' });
  for (const body of [null, [], 'x', {}, { action: 'drop', version: '1' }, { action: 'start' }, { action: 'start', version: '0' }, { action: 'start', version: 1 },
    { action: 'reschedule', version: '1' }, { action: 'reschedule', version: '1', date: '2026-02-30' }, { action: 'reschedule', version: '1', date: '2026-13-40' }, { action: 'reschedule', version: '1', date: '01.12.2026' },
    { action: 'done', version: '1', date: '2026-12-01' }, { action: 'done', version: '1', extra: true }]) {
    assert.equal(typeof parseAction(body), 'string', JSON.stringify(body));
  }
});
