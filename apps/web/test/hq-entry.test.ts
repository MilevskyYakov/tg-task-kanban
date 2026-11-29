import assert from 'node:assert/strict';
import test from 'node:test';

import { isHqEntry, startParamFrom } from '../src/hq/entry.js';

test('HQ opens by /hq path or by the hq start parameter', () => {
  assert.equal(isHqEntry('/hq', undefined), true);
  assert.equal(isHqEntry('/', 'hq'), true);
  assert.equal(isHqEntry('/', undefined), false);
  assert.equal(isHqEntry('/', 'task_x'), false);
  assert.equal(isHqEntry('/', 'HQ'), false);
});

test('URL startapp wins over the session-wide Telegram start parameter', () => {
  const task = 'task_00000000-0000-4000-8000-000000000000_00000000-0000-4000-8000-000000000001';
  assert.equal(startParamFrom(`?startapp=${task}`, 'hq'), task);
  assert.equal(isHqEntry('/', startParamFrom(`?startapp=${task}`, 'hq')), false);
  assert.equal(startParamFrom('', 'hq'), 'hq');
  assert.equal(startParamFrom('', undefined), undefined);
  assert.equal(startParamFrom('?startapp=personal', undefined), 'personal');
});
