export function createRateLimiter({
  limit = 5,
  windowMs = 600_000,
  now = Date.now,
} = {}) {
  const entries = new Map();

  return {
    consume(key) {
      const currentTime = now();
      for (const [entryKey, entry] of entries) {
        if (currentTime >= entry.resetAt) entries.delete(entryKey);
      }
      const existing = entries.get(key);

      if (!existing) {
        entries.set(key, { count: 1, resetAt: currentTime + windowMs });
        return { allowed: true, remaining: limit - 1, retryAfterMs: 0 };
      }

      if (existing.count >= limit) {
        return {
          allowed: false,
          remaining: 0,
          retryAfterMs: existing.resetAt - currentTime,
        };
      }

      existing.count += 1;
      return {
        allowed: true,
        remaining: limit - existing.count,
        retryAfterMs: 0,
      };
    },
  };
}

// This limiter is best-effort per warm Vercel instance. Durable shared storage
// is required before the endpoint receives meaningful public traffic.
export const productionLimiter = createRateLimiter();
