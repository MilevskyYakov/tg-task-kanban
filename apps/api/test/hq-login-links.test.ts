import assert from 'node:assert/strict';
import test from 'node:test';
import { LOGIN_LINK_TTL_MS, LoginLinks, loginUrl } from '../src/hq/login-links.js';

test('HQ login links are one-time, expire and stay bounded', () => {
  const links = new LoginLinks();
  const now = 1_000_000;
  const token = links.issue('7', now);
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(links.redeem(token, now + 1), '7');
  assert.equal(links.redeem(token, now + 2), null, 'second use is refused');

  const late = links.issue('7', now);
  assert.equal(links.redeem(late, now + LOGIN_LINK_TTL_MS), null, 'expired');

  const wrong = links.issue('7', now);
  assert.equal(links.redeem('x'.repeat(43), now), null);
  assert.equal(links.redeem('short', now), null);
  assert.equal(links.redeem(wrong, now), '7', 'a wrong guess does not burn a real link');

  const issued = Array.from({ length: 6 }, () => links.issue('7', now));
  assert.equal(links.redeem(issued[0], now), null, 'oldest dropped beyond the cap');
  assert.equal(links.redeem(issued[5], now), '7');

  assert.equal(loginUrl('https://tasca.example/', 'abc'), 'https://tasca.example/hq?login=abc');
});
