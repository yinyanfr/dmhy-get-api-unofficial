import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDMHYClient, DMHYError } from '../src/index.js';
import type { DMHYClient } from '../src/types.js';
import { response, emptyHTML } from './helpers.js';

const clients: DMHYClient[] = [];
function client(options: Parameters<typeof createDMHYClient>[0] = {}) {
  const value = createDMHYClient({ minIntervalMs: 0, ...options });
  clients.push(value);
  return value;
}
afterEach(async () => {
  await Promise.all(clients.splice(0).map((value) => value.close()));
});

describe('client', () => {
  it('imports/constructs without fetching, and options are static copies', async () => {
    const fetch = vi.fn();
    const c = client({ fetch });
    expect(fetch).not.toHaveBeenCalled();
    const a = await c.getOptions();
    a.data.categories.length = 0;
    expect((await c.getOptions()).data.categories.length).toBeGreaterThan(0);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('coalesces equivalent queries and protects cached results from caller mutation', async () => {
    const fetch = vi.fn(async () => response());
    const c = client({ fetch });
    const [a, b] = await Promise.all([c.getList({ page: '01' }), c.getList({ page: 1 })]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(a.meta.cache).toBe('miss');
    expect(b.meta.cache).toBe('coalesced');
    a.data[0]!.title = 'mutated';
    b.data.length = 0;
    expect((await c.getList()).data[0]?.title).toContain('测试');
    expect((await c.getList()).meta.cache).toBe('hit');
  });
  it('expires fresh data, serves bounded stale on network errors, respects cooldown', async () => {
    let time = 0;
    const fetch = vi
      .fn()
      .mockImplementationOnce(async () => response())
      .mockRejectedValue(new Error('network'));
    const c = client({
      fetch,
      now: () => time,
      freshTtlMs: 100,
      maxAgeMs: 1000,
      backoffBaseMs: 10,
      backoffMaxMs: 20,
    });
    const first = await c.getList();
    time = 100;
    const stale = await c.getList();
    expect(stale.meta.cache).toBe('stale');
    expect(stale.meta.fetchedAt).toBe(first.meta.fetchedAt);
    await c.getList();
    expect(fetch).toHaveBeenCalledTimes(2);
    time = 1000;
    await expect(c.getList()).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    await expect(c.getList()).rejects.toMatchObject({ code: 'COOLDOWN' });
  });
  it('refreshes exactly at TTL and caches valid empty results', async () => {
    let time = 0;
    const fetch = vi.fn(async () => response(emptyHTML));
    const c = client({ fetch, now: () => time, freshTtlMs: 10, maxAgeMs: 100 });
    expect((await c.getList()).data).toEqual([]);
    time = 9;
    expect((await c.getList()).meta.cache).toBe('hit');
    time = 10;
    expect((await c.getList()).meta.cache).toBe('miss');
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('enforces LRU capacity and byte budget', async () => {
    const fetch = vi.fn(async () => response());
    const c = client({ fetch, maxCacheEntries: 2 });
    await c.getList({ keyword: 'a' });
    await c.getList({ keyword: 'b' });
    await c.getList({ keyword: 'a' });
    await c.getList({ keyword: 'c' });
    await c.getList({ keyword: 'b' });
    expect(fetch).toHaveBeenCalledTimes(4);
    const small = client({ fetch, maxCacheBytes: 1 });
    await small.getList();
    await small.getList();
    expect(fetch).toHaveBeenCalledTimes(6);
  });
  it('bounds concurrency, queue and per-key waiters; isolates cancellation', async () => {
    let release!: () => void;
    const fetch = vi.fn(async () => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return response();
    });
    const c = client({ fetch, maxQueue: 1, maxWaitersPerKey: 2 });
    const abort = new AbortController();
    const a = c.getList({}, { signal: abort.signal });
    const rejected = expect(a).rejects.toMatchObject({ code: 'ABORTED' });
    const b = c.getList();
    await expect(c.getList()).rejects.toMatchObject({ code: 'OVERLOADED' });
    const queued = c.getList({ keyword: 'b' });
    const queuedCheck = expect(queued).rejects.toMatchObject({ code: 'CLOSED' });
    await expect(c.getList({ keyword: 'c' })).rejects.toMatchObject({ code: 'OVERLOADED' });
    abort.abort();
    await rejected;
    release();
    expect((await b).meta.cache).toBe('coalesced');
    await c.close();
    await queuedCheck;
    await expect(c.getList()).rejects.toMatchObject({ code: 'CLOSED' });
    await expect(c.getOptions()).rejects.toMatchObject({ code: 'CLOSED' });
    await c.close();
  });
  it('applies start intervals using fake timers', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn(async () => response());
    const c = client({ fetch, minIntervalMs: 2000 });
    await c.getList();
    const pending = c.getList({ keyword: 'next' });
    await vi.advanceTimersByTimeAsync(1999);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(fetch).toHaveBeenCalledTimes(2);
    await c.close();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('bounds uncooperative fetch with timeout and releases resources', async () => {
    vi.useFakeTimers();
    const c = client({ fetch: vi.fn(() => new Promise<Response>(() => {})), timeoutMs: 10 });
    const pending = expect(c.getList()).rejects.toMatchObject({ code: 'UPSTREAM_TIMEOUT' });
    await vi.advanceTimersByTimeAsync(10);
    await pending;
    await c.close();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('bounds queue wait by total deadline and cancels fully abandoned requests', async () => {
    vi.useFakeTimers();
    const c = client({
      fetch: vi.fn(() => new Promise<Response>(() => {})),
      timeoutMs: 1000,
      totalTimeoutMs: 20,
      minIntervalMs: 100,
    });
    const abort = new AbortController();
    const active = expect(c.getList({}, { signal: abort.signal })).rejects.toMatchObject({
      code: 'ABORTED',
    });
    const queued = expect(c.getList({ keyword: 'queued' })).rejects.toMatchObject({
      code: 'UPSTREAM_TIMEOUT',
    });
    abort.abort();
    await active;
    await vi.advanceTimersByTimeAsync(20);
    await queued;
  });
  it('never caches parse failures or serves stale for access denial', async () => {
    let time = 0;
    const fetch = vi
      .fn()
      .mockImplementationOnce(async () => response())
      .mockImplementation(async () => response('denied', 403));
    const c = client({ fetch, now: () => time, freshTtlMs: 10 });
    await c.getList();
    time = 10;
    await expect(c.getList()).rejects.toMatchObject({ code: 'UPSTREAM_BLOCKED' });
    await expect(c.getList()).rejects.toMatchObject({ code: 'COOLDOWN' });
    const bad = client({ fetch: vi.fn(async () => response('not a table')) });
    await expect(bad.getList()).rejects.toMatchObject({ code: 'PARSE_ERROR' });
    await expect(bad.getList()).rejects.toMatchObject({ code: 'COOLDOWN' });
  });
  it('honors Retry-After and increases then caps backoff', async () => {
    let time = 0;
    const fetch = vi.fn(async () => response('busy', 429, { 'retry-after': '2' }));
    const c = client({ fetch, now: () => time, backoffBaseMs: 10, backoffMaxMs: 20 });
    await expect(c.getList()).rejects.toMatchObject({ upstreamStatus: 429 });
    await expect(c.getList()).rejects.toMatchObject({ code: 'COOLDOWN', retryAfterMs: 2000 });
    time = 2000;
    await expect(c.getList()).rejects.toBeInstanceOf(DMHYError);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('rejects invalid configuration and pre-aborted callers without fetching', async () => {
    expect(() => createDMHYClient({ concurrency: 0 })).toThrow();
    expect(() => createDMHYClient({ maxAgeMs: 1 })).toThrow();
    const fetch = vi.fn();
    const c = client({ fetch });
    await expect(c.getList({}, { signal: AbortSignal.abort() })).rejects.toMatchObject({
      code: 'ABORTED',
    });
    expect(fetch).not.toHaveBeenCalled();
  });
  it('increases/caps backoff and resets it after a successful recovery', async () => {
    let time = 0;
    let failing = true;
    const fetch = vi.fn(async () => {
      if (failing) throw new Error('offline');
      return response();
    });
    const c = client({ fetch, now: () => time, backoffBaseMs: 10, backoffMaxMs: 20 });
    for (const wait of [10, 20, 20]) {
      await expect(c.getList()).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
      await expect(c.getList()).rejects.toMatchObject({ code: 'COOLDOWN', retryAfterMs: wait });
      time += wait;
    }
    failing = false;
    await c.getList();
    failing = true;
    await expect(c.getList({ keyword: 'new' })).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    await expect(c.getList({ keyword: 'new' })).rejects.toMatchObject({ retryAfterMs: 10 });
  });
  it('does not let an older in-flight success clear Retry-After or reset failure history', async () => {
    let time = 0;
    let finish!: (value: Response) => void;
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementationOnce(async () => response('busy', 429, { 'retry-after': '60' }))
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            finish = resolve;
          }),
      )
      .mockImplementationOnce(async () => {
        throw new Error('still failing');
      })
      .mockImplementation(async () => response());
    const c = client({
      fetch,
      now: () => time,
      concurrency: 2,
      backoffBaseMs: 10,
      backoffMaxMs: 100,
    });
    const failed = expect(c.getList({ keyword: 'a' })).rejects.toMatchObject({
      upstreamStatus: 429,
    });
    const older = c.getList({ keyword: 'b' });
    await failed;
    time = 1;
    finish(response());
    await older;
    await expect(c.getList({ keyword: 'c' })).rejects.toMatchObject({
      code: 'COOLDOWN',
      retryAfterMs: 59_999,
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    time = 60_000;
    await expect(c.getList({ keyword: 'c' })).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    await expect(c.getList({ keyword: 'c' })).rejects.toMatchObject({
      code: 'COOLDOWN',
      retryAfterMs: 20,
    });
    time = 60_020;
    await c.getList({ keyword: 'c' });
    // A request started after cooldown can recover the client.
    await c.getList({ keyword: 'd' });
    expect(fetch).toHaveBeenCalledTimes(5);
  });
  it('preserves the longest cooldown when concurrent failures complete out of order', async () => {
    let time = 0;
    let finish!: (value: Response) => void;
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementationOnce(async () => response('busy', 429, { 'retry-after': '60' }))
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            finish = resolve;
          }),
      );
    const c = client({
      fetch,
      now: () => time,
      concurrency: 2,
      backoffBaseMs: 10,
      backoffMaxMs: 100,
    });
    const first = expect(c.getList({ keyword: 'a' })).rejects.toMatchObject({
      upstreamStatus: 429,
    });
    const second = expect(c.getList({ keyword: 'b' })).rejects.toMatchObject({
      upstreamStatus: 503,
    });
    await first;
    time = 1;
    finish(response('unavailable', 503));
    await second;
    await expect(c.getList({ keyword: 'c' })).rejects.toMatchObject({
      code: 'COOLDOWN',
      retryAfterMs: 59_999,
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('removes canceled subscribers immediately and keeps remaining callers isolated', async () => {
    let finish!: (value: Response) => void;
    const fetch = vi.fn<typeof globalThis.fetch>(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
    );
    const c = client({ fetch, maxWaitersPerKey: 2 });
    const active = c.getList();
    for (let index = 0; index < 100; index++) {
      const controller = new AbortController();
      const listener = vi.spyOn(controller.signal, 'removeEventListener');
      const canceled = expect(c.getList({}, { signal: controller.signal })).rejects.toMatchObject({
        code: 'ABORTED',
      });
      controller.abort();
      await canceled;
      expect(listener).toHaveBeenCalledWith('abort', expect.any(Function));
    }
    const remaining = c.getList();
    await expect(c.getList()).rejects.toMatchObject({ code: 'OVERLOADED' });
    finish(response());
    const [a, b] = await Promise.all([active, remaining]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(a.meta.cache).toBe('miss');
    expect(b.meta.cache).toBe('coalesced');
    a.data.length = 0;
    expect(b.data).toHaveLength(1);
  });
  it('bounds true concurrent work and independently cancels queued tasks', async () => {
    const releases: (() => void)[] = [];
    const fetch = vi.fn(async () => {
      await new Promise<void>((resolve) => releases.push(resolve));
      return response();
    });
    const c = client({ fetch, concurrency: 2 });
    const a = c.getList({ keyword: 'a' });
    const b = c.getList({ keyword: 'b' });
    const abort = new AbortController();
    const queued = expect(
      c.getList({ keyword: 'queued' }, { signal: abort.signal }),
    ).rejects.toMatchObject({ code: 'ABORTED' });
    expect(fetch).toHaveBeenCalledTimes(2);
    abort.abort();
    await queued;
    for (const release of releases) release();
    await Promise.all([a, b]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('serves stale on 5xx but never on changed page structure', async () => {
    let time = 0;
    let body = 'server error';
    let status = 503;
    const fetch = vi
      .fn()
      .mockImplementationOnce(async () => response())
      .mockImplementation(async () => response(body, status));
    const c = client({ fetch, now: () => time, freshTtlMs: 10, backoffBaseMs: 1, backoffMaxMs: 1 });
    await c.getList();
    time = 10;
    expect((await c.getList()).meta.stale).toBe(true);
    time = 11;
    body = '<html>changed structure</html>';
    status = 200;
    await expect(c.getList()).rejects.toMatchObject({ code: 'PARSE_ERROR' });
    await expect(c.getList()).rejects.toMatchObject({ code: 'COOLDOWN' });
  });
});
