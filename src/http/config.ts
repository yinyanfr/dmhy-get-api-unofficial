export function readServerConfig(env: Record<string, string | undefined> = process.env) {
  const integer = (name: string, fallback: number, min: number, max: number): number => {
    const raw = env[name];
    if (raw === undefined) return fallback;
    const value = Number(raw);
    if (!/^-?\d+$/.test(raw) || !Number.isSafeInteger(value) || value < min || value > max) {
      throw new TypeError(`Invalid environment variable: ${name}`);
    }
    return value;
  };
  const list = (name: string): string[] =>
    (env[name] ?? '')
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean);
  const corsOrigins = list('CORS_ORIGINS');
  for (const origin of corsOrigins) {
    if (origin !== '*' && new URL(origin).origin !== origin)
      throw new TypeError('Invalid CORS_ORIGINS');
  }
  const trustProxy = list('TRUST_PROXY');
  if (trustProxy.some((value) => ['true', 'false', '*'].includes(value)))
    throw new TypeError('Use explicit proxy addresses/subnets');
  return {
    host: env.HOST ?? '127.0.0.1',
    port: integer('PORT', 20226, 1, 65535),
    corsOrigins,
    trustProxy,
    rateLimit: {
      max: integer('RATE_LIMIT_MAX', 60, 1, 1_000_000),
      windowMs: integer('RATE_LIMIT_WINDOW_MS', 60_000, 1, 86_400_000),
      maxKeys: integer('RATE_LIMIT_MAX_KEYS', 10_000, 1, 1_000_000),
    },
    client: {
      freshTtlMs: integer('CACHE_TTL_MS', 600_000, 1, 86_400_000),
      maxAgeMs: integer('CACHE_MAX_AGE_MS', 3_600_000, 1, 604_800_000),
      maxCacheEntries: integer('CACHE_MAX_ENTRIES', 500, 1, 100_000),
      maxCacheBytes: integer('CACHE_MAX_BYTES', 33_554_432, 1, 1_073_741_824),
      concurrency: integer('UPSTREAM_CONCURRENCY', 1, 1, 10),
      minIntervalMs: integer('UPSTREAM_INTERVAL_MS', 2000, 0, 60_000),
      maxQueue: integer('UPSTREAM_MAX_QUEUE', 20, 0, 1000),
      maxWaitersPerKey: integer('UPSTREAM_MAX_WAITERS', 100, 1, 10_000),
      timeoutMs: integer('UPSTREAM_TIMEOUT_MS', 15_000, 1, 120_000),
      totalTimeoutMs: integer('QUERY_TIMEOUT_MS', 30_000, 1, 300_000),
      maxResponseBytes: integer('UPSTREAM_MAX_BYTES', 5_242_880, 1, 52_428_800),
      backoffBaseMs: integer('BACKOFF_BASE_MS', 5000, 1, 3_600_000),
      backoffMaxMs: integer('BACKOFF_MAX_MS', 300_000, 1, 86_400_000),
      timezoneOffsetMinutes: integer('UPSTREAM_TIMEZONE_OFFSET_MINUTES', 480, -840, 840),
    },
  };
}
