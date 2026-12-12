type Rule = { window: number; max: number };
type Entry = { requests: number[]; expiresAt: number };

/** Atomic, process-local rolling windows. Active polling must not extend old requests' lifetime. */
export function createAuthRateLimitStorage(clock: () => number = Date.now, maximumKeys = 10_000) {
  const entries = new Map<string, Entry>();
  let nextPrune = 0;
  return {
    async consume(key: string, rule: Rule): Promise<{ allowed: boolean; retryAfter: number | null }> {
      // No await between reading and recording: simultaneous requests share the same limit.
      const now = clock();
      if (now >= nextPrune || entries.size >= maximumKeys) {
        for (const [storedKey, entry] of entries) if (entry.expiresAt <= now) entries.delete(storedKey);
        nextPrune = now + 60_000;
      }
      const windowMs = rule.window * 1000;
      const requests = (entries.get(key)?.requests ?? []).filter(time => time > now - windowMs);
      if (requests.length >= rule.max) return {
        allowed: false,
        retryAfter: Math.max(1, Math.ceil((requests[0] + windowMs - now) / 1000)),
      };
      // Never evict an active bucket to admit a new key: that could bypass limits.
      if (!entries.has(key) && entries.size >= maximumKeys) return { allowed: false, retryAfter: 1 };
      requests.push(now);
      entries.set(key, { requests, expiresAt: now + windowMs });
      return { allowed: true, retryAfter: null };
    },
  };
}
