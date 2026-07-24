import test from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimiter } from '../server/rate-limit.js';

test('allows five requests and rejects the sixth in one window', () => {
  let now = 0;
  const limiter = createRateLimiter({ limit: 5, windowMs: 600_000, now: () => now });

  for (let i = 0; i < 5; i += 1) {
    assert.deepEqual(limiter.consume('ip'), {
      allowed: true,
      remaining: 4 - i,
      retryAfterMs: 0,
    });
  }

  assert.deepEqual(limiter.consume('ip'), {
    allowed: false,
    remaining: 0,
    retryAfterMs: 600_000,
  });

  now = 600_001;
  assert.deepEqual(limiter.consume('ip'), {
    allowed: true,
    remaining: 4,
    retryAfterMs: 0,
  });
});

test('tracks request budgets independently by key', () => {
  const limiter = createRateLimiter({ limit: 1, windowMs: 1_000, now: () => 100 });

  assert.equal(limiter.consume('first').allowed, true);
  assert.equal(limiter.consume('first').allowed, false);
  assert.equal(limiter.consume('second').allowed, true);
});
