import test from 'node:test';
import assert from 'node:assert/strict';
import {createAuthRateLimitStorage} from '../../apps/web/src/server/auth/rate-limit-storage.ts';

test('regular session polling remains allowed beyond a minute without any idle period', async () => {
  let now = 0;
  const storage = createAuthRateLimitStorage(() => now);
  for (let poll = 0; poll < 180; poll++) {
    assert.deepEqual(await storage.consume('client|/session-status', {window: 60, max: 60}), {allowed: true, retryAfter: null});
    now += 10_000;
  }
});

test('simultaneous bursts are bounded and requests expire individually at the window boundary', async () => {
  let now = 0;
  const storage = createAuthRateLimitStorage(() => now);
  const rule = {window: 60, max: 10};
  const burst = await Promise.all(Array.from({length: 11}, () => storage.consume('client|/sign-in/social', rule)));
  assert.equal(burst.filter(result => result.allowed).length, 10);
  assert.equal(burst[10].retryAfter, 60);
  now = 59_000;
  assert.deepEqual(await storage.consume('client|/sign-in/social', rule), {allowed: false, retryAfter: 1});
  now = 60_000;
  assert.equal((await storage.consume('client|/sign-in/social', rule)).allowed, true);
  now = 61_000;
  for (let i = 0; i < 9; i++) assert.equal((await storage.consume('client|/sign-in/social', rule)).allowed, true);
  assert.equal((await storage.consume('client|/sign-in/social', rule)).allowed, false);
  now = 120_000;
  assert.equal((await storage.consume('client|/sign-in/social', rule)).allowed, true);
  assert.equal((await storage.consume('client|/sign-in/social', rule)).allowed, false);
});

test('client/path buckets are independent and capacity fails closed until idle entries expire', async () => {
  let now = 0;
  const storage = createAuthRateLimitStorage(() => now, 2);
  const rule = {window: 60, max: 1};
  assert.equal((await storage.consume('a|/status', rule)).allowed, true);
  assert.equal((await storage.consume('b|/status', rule)).allowed, true);
  assert.equal((await storage.consume('a|/status', rule)).allowed, false);
  assert.equal((await storage.consume('a|/login', rule)).allowed, false);
  now = 60_000;
  assert.equal((await storage.consume('a|/login', rule)).allowed, true);
  assert.equal((await storage.consume('a|/status', rule)).allowed, true);
});
