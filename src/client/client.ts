import { DMHYError, abortError } from '../errors.js';
import { normalizeQuery } from '../query.js';
import { parseDMHYList } from '../parser/list.js';
import { parseDMHYTopic } from '../parser/topic.js';
import { normalizeTopicSlug } from '../topic.js';
import { parseDMHYSearchOptions } from '../parser/options.js';
import type {
  DMHYClient,
  DMHYItem,
  DMHYTopic,
  ListResult,
  TopicResult,
  ListMeta,
  DMHYQuery,
  CallOptions,
} from '../types.js';
import { Scheduler } from './scheduler.js';
import { fetchHTML } from './transport.js';

export const CLIENT_DEFAULTS = Object.freeze({
  freshTtlMs: 600_000,
  maxAgeMs: 3_600_000,
  maxCacheEntries: 500,
  maxCacheBytes: 32 * 1024 * 1024,
  concurrency: 1,
  minIntervalMs: 2000,
  maxQueue: 20,
  maxWaitersPerKey: 100,
  timeoutMs: 15_000,
  totalTimeoutMs: 30_000,
  maxResponseBytes: 5 * 1024 * 1024,
  backoffBaseMs: 5000,
  backoffMaxMs: 300_000,
  timezoneOffsetMinutes: 480,
});

export interface ClientEvent {
  type: 'cache' | 'upstream';
  status: string;
  durationMs?: number;
}

export interface ClientOptions extends Partial<
  typeof CLIENT_DEFAULTS extends infer T ? { [K in keyof T]: number } : never
> {
  fetch?: typeof globalThis.fetch;
  now?: () => number;
  onEvent?: (event: ClientEvent) => void;
}

interface Entry {
  data: DMHYItem[] | DMHYTopic;
  fetchedAt: number;
  bytes: number;
}
interface Flight {
  controller: AbortController;
  promise: Promise<void>;
  waiters: Set<(value?: Result, error?: unknown) => void>;
}

interface Result {
  data: Entry['data'];
  meta: ListMeta;
}

const staleEligible = (error: unknown): boolean =>
  error instanceof DMHYError &&
  (['NETWORK_ERROR', 'UPSTREAM_TIMEOUT'].includes(error.code) ||
    (error.code === 'UPSTREAM_STATUS' &&
      (error.upstreamStatus === 429 || (error.upstreamStatus ?? 0) >= 500)));

export function createDMHYClient(options: ClientOptions = {}): DMHYClient {
  const config = { ...CLIENT_DEFAULTS, ...options };
  for (const key of Object.keys(CLIENT_DEFAULTS) as (keyof typeof CLIENT_DEFAULTS)[]) {
    const value = config[key];
    const min = ['minIntervalMs', 'maxQueue', 'timezoneOffsetMinutes'].includes(key) ? 0 : 1;
    if (
      !Number.isSafeInteger(value) ||
      (key !== 'timezoneOffsetMinutes' && value < min) ||
      (key.endsWith('Ms') && value > 2_147_483_647)
    ) {
      throw new TypeError(`Invalid client option: ${key}`);
    }
  }
  if (
    config.maxAgeMs < config.freshTtlMs ||
    Math.abs(config.timezoneOffsetMinutes) > 840 ||
    config.backoffMaxMs < config.backoffBaseMs
  )
    throw new TypeError('Invalid client option bounds');
  const now = options.now ?? Date.now;
  const scheduler = new Scheduler(config.concurrency, config.minIntervalMs, config.maxQueue, now);
  const cache = new Map<string, Entry>();
  const flights = new Map<string, Flight>();
  let cacheBytes = 0;
  let closed = false;
  let failures = 0;
  // Monotonic: an older in-flight success cannot recover a newer failure.
  let failureVersion = 0;
  let cooldownUntil = 0;
  let lastFailure: unknown;

  function emit(event: ClientEvent): void {
    try {
      options.onEvent?.(event);
    } catch {
      /* Observability must not change request outcomes. */
    }
  }

  function drop(key: string): void {
    cacheBytes -= cache.get(key)?.bytes ?? 0;
    cache.delete(key);
  }

  function cached(key: string): Entry | undefined {
    const entry = cache.get(key);
    if (entry && now() - entry.fetchedAt >= config.maxAgeMs) {
      drop(key);
      return undefined;
    }
    if (entry) {
      cache.delete(key);
      cache.set(key, entry);
    }
    return entry;
  }

  function result(entry: Entry, status: ListMeta['cache']): Result {
    return {
      data: structuredClone(entry.data),
      meta: {
        fetchedAt: new Date(entry.fetchedAt).toISOString(),
        expiresAt: new Date(entry.fetchedAt + config.freshTtlMs).toISOString(),
        staleUntil: new Date(entry.fetchedAt + config.maxAgeMs).toISOString(),
        cache: status,
        stale: status === 'stale',
      },
    };
  }

  function checkCooldown(): void {
    if (now() < cooldownUntil)
      throw new DMHYError('COOLDOWN', '上游失败冷却中', cooldownUntil - now());
  }

  function start(key: string, load: (signal: AbortSignal) => Promise<Entry['data']>): Flight {
    const controller = new AbortController();
    const deadline = setTimeout(
      () => controller.abort(new DMHYError('UPSTREAM_TIMEOUT', '查询总期限已到')),
      config.totalTimeoutMs,
    );
    const flight: Flight = { controller, waiters: new Set(), promise: Promise.resolve() };
    flight.promise = scheduler
      .run(async () => {
        checkCooldown();
        const startedAtFailureVersion = failureVersion;
        const timeout = setTimeout(
          () => controller.abort(new DMHYError('UPSTREAM_TIMEOUT', '上游请求超时')),
          config.timeoutMs,
        );
        const started = now();
        try {
          const data = await load(controller.signal);
          if (controller.signal.aborted) throw controller.signal.reason;
          const entry = { data, fetchedAt: now(), bytes: Buffer.byteLength(JSON.stringify(data)) };
          if (entry.bytes <= config.maxCacheBytes) {
            drop(key);
            // Lazy age pruning avoids a persistent cleanup timer.
            for (const [oldKey, old] of cache) {
              if (now() - old.fetchedAt >= config.maxAgeMs) drop(oldKey);
            }
            cache.set(key, entry);
            cacheBytes += entry.bytes;
            while (cache.size > config.maxCacheEntries || cacheBytes > config.maxCacheBytes)
              drop(cache.keys().next().value!);
          }
          if (failureVersion === startedAtFailureVersion) {
            failures = 0;
            cooldownUntil = 0;
            lastFailure = undefined;
          }
          emit({ type: 'upstream', status: 'success', durationMs: now() - started });
          return result(entry, 'miss');
        } catch (error) {
          if (
            error instanceof DMHYError &&
            !['ABORTED', 'CLOSED', 'TOPIC_NOT_FOUND'].includes(error.code)
          ) {
            failures++;
            failureVersion++;
            lastFailure = error;
            cooldownUntil = Math.max(
              cooldownUntil,
              now() +
                Math.max(
                  Math.min(
                    config.backoffBaseMs * 2 ** Math.min(failures - 1, 20),
                    config.backoffMaxMs,
                  ),
                  error.retryAfterMs ?? 0,
                ),
            );
            emit({ type: 'upstream', status: error.code, durationMs: now() - started });
          }
          throw error;
        } finally {
          clearTimeout(timeout);
        }
      }, controller.signal)
      .catch((error: unknown) => {
        // A task canceled while queued still preserves the total-deadline reason.
        if (controller.signal.aborted) throw controller.signal.reason ?? abortError();
        throw error;
      })
      .finally(() => {
        clearTimeout(deadline);
        if (flights.get(key) === flight) flights.delete(key);
      })
      // One subscription per flight, not one per caller. Aborted callers can be
      // removed immediately instead of being retained by a pending Promise.
      .then(
        (value) => {
          for (const finish of flight.waiters) finish(value);
        },
        (error: unknown) => {
          for (const finish of flight.waiters) finish(undefined, error);
        },
      );
    flights.set(key, flight);
    return flight;
  }

  function wait(flight: Flight, signal?: AbortSignal): Promise<Result> {
    if (flight.waiters.size >= config.maxWaitersPerKey)
      return Promise.reject(new DMHYError('OVERLOADED', '同一查询等待者过多', 2000));
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (value?: Result, error?: unknown) => {
        if (done) return;
        done = true;
        signal?.removeEventListener('abort', abort);
        flight.waiters.delete(finish);
        if (error) reject(error);
        else resolve(structuredClone(value!));
      };
      const abort = () => {
        finish(undefined, abortError());
        if (flight.waiters.size === 0) flight.controller.abort(abortError());
      };
      flight.waiters.add(finish);
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) abort();
    });
  }

  function available(call: CallOptions): void {
    if (closed) throw new DMHYError('CLOSED', '客户端已关闭');
    if (call.signal?.aborted) throw abortError();
  }

  async function request(
    key: string,
    load: (signal: AbortSignal) => Promise<Entry['data']>,
    call: CallOptions,
  ): Promise<Result> {
    const entry = cached(key);
    if (entry && now() - entry.fetchedAt < config.freshTtlMs) {
      emit({ type: 'cache', status: 'hit' });
      return result(entry, 'hit');
    }
    try {
      checkCooldown();
      let flight = flights.get(key);
      // A fully abandoned request must not capture a subsequent caller.
      if (flight?.controller.signal.aborted) flight = undefined;
      const coalesced = !!flight;
      const value = await wait(flight ?? start(key, load), call.signal);
      if (coalesced) value.meta.cache = 'coalesced';
      emit({ type: 'cache', status: value.meta.cache });
      return value;
    } catch (error) {
      // A definitive deletion invalidates an old success but is not a global outage.
      if (error instanceof DMHYError && error.code === 'TOPIC_NOT_FOUND') drop(key);
      const old = cached(key);
      if (
        !call.signal?.aborted &&
        old &&
        (staleEligible(error) ||
          (error instanceof DMHYError && error.code === 'COOLDOWN' && staleEligible(lastFailure)))
      ) {
        emit({ type: 'cache', status: 'stale' });
        return result(old, 'stale');
      }
      throw error;
    }
  }

  const transportOptions = {
    fetch: options.fetch ?? globalThis.fetch,
    maxResponseBytes: config.maxResponseBytes,
    now,
  };
  const parserOptions = { timezoneOffsetMinutes: config.timezoneOffsetMinutes };
  return {
    async getList(query: DMHYQuery = {}, call: CallOptions = {}) {
      available(call);
      const normalized = normalizeQuery(query);
      // Disjoint key namespaces ensure each public method's data shape.
      return request(
        `list:${JSON.stringify(normalized)}`,
        async (signal) =>
          parseDMHYList(
            await fetchHTML({ kind: 'list', query: normalized }, signal, transportOptions),
            parserOptions,
          ),
        call,
      ) as Promise<ListResult>;
    },
    async getTopic(slug: string, call: CallOptions = {}) {
      available(call);
      const normalized = normalizeTopicSlug(slug);
      return request(
        `topic:${normalized}`,
        async (signal) =>
          parseDMHYTopic(
            await fetchHTML({ kind: 'topic', slug: normalized }, signal, transportOptions),
            normalized,
            parserOptions,
          ),
        call,
      ) as Promise<TopicResult>;
    },
    async getOptions() {
      if (closed) throw new DMHYError('CLOSED', '客户端已关闭');
      return {
        data: parseDMHYSearchOptions(),
        meta: { source: 'static', snapshot: 'legacy-2022' },
      };
    },
    async close() {
      closed = true;
      scheduler.close();
      for (const flight of flights.values())
        flight.controller.abort(new DMHYError('CLOSED', '客户端已关闭'));
      await Promise.allSettled([...flights.values()].map((flight) => flight.promise));
      cache.clear();
      cacheBytes = 0;
    },
  };
}
