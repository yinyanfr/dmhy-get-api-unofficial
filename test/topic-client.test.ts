import { readFileSync } from 'node:fs';
import { load } from 'cheerio';
import { afterEach, expect, it, vi } from 'vitest';
import { createDMHYClient, type DMHYClient } from '../src/index.js';
import { response } from './helpers.js';

const slug = '732031_Seitokai_ni_mo_Ana_wa_Aru%21_08_1080p';
const topicHTML = readFileSync(new URL('./fixtures/topic-single.html', import.meta.url), 'utf8');
const clients: DMHYClient[] = [];
const client = (options: Parameters<typeof createDMHYClient>[0] = {}) => {
  const c = createDMHYClient({ minIntervalMs: 0, ...options });
  clients.push(c);
  return c;
};
afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
  vi.useRealTimers();
});

it('fetches a single fixed-origin topic, coalesces normalized slugs and clones cached results', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => response(topicHTML));
  const c = client({ fetch });
  expect(fetch).not.toHaveBeenCalled();
  const [a, b] = await Promise.all([c.getTopic(slug), c.getTopic(decodeURIComponent(slug))]);
  expect(fetch).toHaveBeenCalledOnce();
  expect(String(fetch.mock.calls[0]![0])).toBe(`https://share.dmhy.org/topics/view/${slug}.html`);
  expect(a.meta.cache).toBe('miss');
  expect(b.meta.cache).toBe('coalesced');
  a.data.description.length = 0;
  b.data.files!.length = 0;
  const cached = await c.getTopic(slug);
  expect(cached.meta.cache).toBe('hit');
  expect(cached.data.description.length).toBeGreaterThan(0);
  expect(cached.data.files).toHaveLength(1);
});

it('rejects invalid slugs and pre-canceled calls without fetching', async () => {
  const fetch = vi.fn();
  const c = client({ fetch });
  await expect(c.getTopic('https://evil.test/')).rejects.toMatchObject({ code: 'INVALID_QUERY' });
  await expect(c.getTopic(slug, { signal: AbortSignal.abort() })).rejects.toMatchObject({
    code: 'ABORTED',
  });
  expect(fetch).not.toHaveBeenCalled();
});

it('caches usable details with an explicit missing-name reason rather than an empty file list', async () => {
  const html = readFileSync(
    new URL('./fixtures/topic-missing-file-name.html', import.meta.url),
    'utf8',
  );
  const fetch = vi.fn<typeof globalThis.fetch>(async () => response(html));
  const c = client({ fetch });
  const first = await c.getTopic(slug);
  expect(first.meta.cache).toBe('miss');
  expect(first.data.files).toBeUndefined();
  expect(first.data.filesUnavailableReason).toBe('missing-name');
  const cached = await c.getTopic(slug);
  expect(cached.meta.cache).toBe('hit');
  expect(cached.data).toEqual(first.data);
  expect(fetch).toHaveBeenCalledOnce();
});

it('shares concurrency, queue size and per-key waiter limits between lists and topics', async () => {
  let release!: (value: Response) => void;
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          release = resolve;
        }),
    )
    .mockImplementation(async () => response(topicHTML));
  const c = client({ fetch, maxQueue: 1, maxWaitersPerKey: 1 });
  const list = c.getList();
  const detail = c.getTopic(slug);
  await expect(c.getTopic(slug)).rejects.toMatchObject({ code: 'OVERLOADED' });
  await expect(c.getTopic('123_another')).rejects.toMatchObject({ code: 'OVERLOADED' });
  expect(fetch).toHaveBeenCalledOnce();
  release(response());
  await list;
  expect((await detail).data.id).toBe(slug);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('shares request start intervals rather than scheduling lists and topics independently', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn<typeof globalThis.fetch>(async (url) =>
    response(String(url).includes('/topics/view/') ? topicHTML : undefined),
  );
  const c = client({ fetch, minIntervalMs: 100 });
  const list = c.getList();
  await vi.advanceTimersByTimeAsync(0);
  await list;
  const detail = c.getTopic(slug);
  await vi.advanceTimersByTimeAsync(99);
  expect(fetch).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1);
  await detail;
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('shares entry count LRU and byte budgets across both result types', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async (url) =>
    response(String(url).includes('/topics/view/') ? topicHTML : undefined),
  );
  const c = client({ fetch, maxCacheEntries: 1 });
  await c.getList();
  await c.getTopic(slug);
  await c.getList();
  expect(fetch).toHaveBeenCalledTimes(3);
  const tiny = client({ fetch, maxCacheBytes: 1 });
  await tiny.getTopic(slug);
  await tiny.getTopic(slug);
  expect(fetch).toHaveBeenCalledTimes(5);
  const listBytes = Buffer.byteLength(JSON.stringify((await c.getList()).data));
  const topicBytes = Buffer.byteLength(JSON.stringify((await c.getTopic(slug)).data));
  const budget = client({ fetch, maxCacheBytes: Math.max(listBytes, topicBytes) });
  await budget.getList();
  await budget.getTopic(slug);
  expect((await budget.getList()).meta.cache).toBe('miss');
});

it.each([404, 410])(
  'maps status %s to TOPIC_NOT_FOUND, without caching or globally cooling down',
  async (status) => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementationOnce(async () => response('missing', status))
      .mockImplementationOnce(async () => response(topicHTML))
      .mockImplementation(async () => response());
    const c = client({ fetch });
    await expect(c.getTopic(slug)).rejects.toMatchObject({ code: 'TOPIC_NOT_FOUND' });
    expect((await c.getTopic(slug)).meta.cache).toBe('miss');
    await c.getList();
    expect(fetch).toHaveBeenCalledTimes(3);
  },
);

it('invalidates an expired cached detail when a deletion is confirmed, never serving it stale', async () => {
  let time = 0;
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementationOnce(async () => response(topicHTML))
    .mockImplementationOnce(async () => response('missing', 404))
    .mockRejectedValue(new Error('offline'));
  const c = client({ fetch, now: () => time, freshTtlMs: 10, maxAgeMs: 100 });
  await c.getTopic(slug);
  time = 10;
  await expect(c.getTopic(slug)).rejects.toMatchObject({ code: 'TOPIC_NOT_FOUND' });
  await expect(c.getTopic(slug)).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
});

it('treats the real HTTP 200 missing-topic page as absent, not a success or global failure', async () => {
  const missing = readFileSync(new URL('./fixtures/topic-not-found.html', import.meta.url), 'utf8');
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementationOnce(async () => response(missing))
    .mockImplementation(async () => response());
  const c = client({ fetch });
  await expect(c.getTopic(slug)).rejects.toMatchObject({ code: 'TOPIC_NOT_FOUND' });
  await c.getList();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('preserves finite stale metadata and shares cooldown with lists', async () => {
  let time = 0;
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementationOnce(async () => response(topicHTML))
    .mockRejectedValue(new Error('offline'));
  const c = client({
    fetch,
    now: () => time,
    freshTtlMs: 10,
    maxAgeMs: 100,
    backoffBaseMs: 10,
    backoffMaxMs: 10,
  });
  const first = await c.getTopic(slug);
  time = 10;
  const stale = await c.getTopic(slug);
  expect(stale.meta).toEqual({ ...first.meta, cache: 'stale', stale: true });
  await expect(c.getList()).rejects.toMatchObject({ code: 'COOLDOWN' });
  expect((await c.getTopic(slug)).meta.stale).toBe(true);
  expect(fetch).toHaveBeenCalledTimes(2);
  time = 100;
  await expect(c.getTopic(slug)).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
});

it.each([
  [429, 'UPSTREAM_STATUS', true],
  [503, 'UPSTREAM_STATUS', true],
  [403, 'UPSTREAM_BLOCKED', false],
  [401, 'UPSTREAM_BLOCKED', false],
  [200, 'PARSE_ERROR', false],
])('only permits stale fallback for eligible failures (%s)', async (status, code, eligible) => {
  let time = 0;
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementationOnce(async () => response(topicHTML))
    .mockImplementation(async () => response('bad', status));
  const c = client({ fetch, now: () => time, freshTtlMs: 1 });
  await c.getTopic(slug);
  time = 2;
  if (eligible) expect((await c.getTopic(slug)).meta.stale).toBe(true);
  else await expect(c.getTopic(slug)).rejects.toMatchObject({ code });
});

it('isolates canceled topic subscribers and closes shared queued and active work', async () => {
  let release!: (value: Response) => void;
  const fetch = vi.fn<typeof globalThis.fetch>(
    () =>
      new Promise<Response>((resolve) => {
        release = resolve;
      }),
  );
  const c = client({ fetch });
  const controller = new AbortController();
  const a = c.getTopic(slug, { signal: controller.signal });
  const checkA = expect(a).rejects.toMatchObject({ code: 'ABORTED' });
  const b = c.getTopic(slug);
  controller.abort();
  await checkA;
  release(response(topicHTML));
  expect((await b).meta.cache).toBe('coalesced');
  const active = expect(c.getTopic('123_other')).rejects.toMatchObject({ code: 'CLOSED' });
  const queued = expect(c.getList()).rejects.toMatchObject({ code: 'CLOSED' });
  await c.close();
  await Promise.all([active, queued]);
  await expect(c.getTopic(slug)).rejects.toMatchObject({ code: 'CLOSED' });
});

it('enforces total timeout while a topic waits for the shared request interval', async () => {
  vi.useFakeTimers();
  const c = client({
    fetch: async () => response(),
    minIntervalMs: 100,
    timeoutMs: 100,
    totalTimeoutMs: 10,
  });
  const list = c.getList();
  await vi.advanceTimersByTimeAsync(0);
  await list;
  const detail = expect(c.getTopic(slug)).rejects.toMatchObject({ code: 'UPSTREAM_TIMEOUT' });
  await vi.advanceTimersByTimeAsync(10);
  await detail;
});

it.each([
  'https://evil.test/',
  'https://share.dmhy.org/user/login',
  'https://share.dmhy.org/topics/view/123_other.html',
])('rejects topic redirects to %s', async (location) => {
  const fetch = vi.fn(async () => response('', 302, { location }));
  const c = client({ fetch });
  await expect(c.getTopic(slug)).rejects.toMatchObject({ code: 'UPSTREAM_BLOCKED' });
  expect(fetch).toHaveBeenCalledOnce();
});

it('keeps oversized topic responses out of the success cache', async () => {
  const fetch = vi.fn(async () => response(topicHTML));
  const c = client({ fetch, maxResponseBytes: 100 });
  await expect(c.getTopic(slug)).rejects.toMatchObject({ code: 'RESPONSE_TOO_LARGE' });
});

it('does not cache malformed file-list successes or serve them as stale', async () => {
  let time = 0;
  const $ = load(topicHTML);
  $('.file_list').html('<p>File listing temporarily unavailable</p>');
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementationOnce(async () => response(topicHTML))
    .mockImplementationOnce(async () => response($.html()))
    .mockImplementation(async () => response(topicHTML));
  const c = client({
    fetch,
    now: () => time,
    freshTtlMs: 1,
    backoffBaseMs: 1,
    backoffMaxMs: 1,
  });
  await c.getTopic(slug);
  time = 1;
  await expect(c.getTopic(slug)).rejects.toMatchObject({ code: 'PARSE_ERROR' });
  time = 2;
  const refreshed = await c.getTopic(slug);
  expect(refreshed.meta.cache).toBe('miss');
  expect(refreshed.data.files).toHaveLength(1);
  expect(fetch).toHaveBeenCalledTimes(3);
});

it.each(['list', 'topic'] as const)(
  'preserves new cooldown when an older concurrent %s succeeds',
  async (olderKind) => {
    let release!: (value: Response) => void;
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            release = resolve;
          }),
      )
      .mockImplementationOnce(async () => response('busy', 429, { 'retry-after': '60' }));
    const c = client({ fetch, concurrency: 2 });
    const older = olderKind === 'list' ? c.getList() : c.getTopic(slug);
    const failed = olderKind === 'list' ? c.getTopic(slug) : c.getList();
    await expect(failed).rejects.toMatchObject({ code: 'UPSTREAM_STATUS' });
    release(response(olderKind === 'list' ? undefined : topicHTML));
    await older;
    await expect(c.getTopic('123_another')).rejects.toMatchObject({ code: 'COOLDOWN' });
    expect(fetch).toHaveBeenCalledTimes(2);
  },
);
