import { expect, it, vi } from 'vitest';
import { createDMHYClient } from '../src/index.js';
import { response } from './helpers.js';

it('uses a fixed origin and encodes search text once', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => response());
  const c = createDMHYClient({ fetch });
  try {
    await c.getList({ keyword: '动画 100%+' });
    const url = new URL(String(fetch.mock.calls[0]?.[0]));
    expect(url.origin).toBe('https://share.dmhy.org');
    expect(url.pathname).toBe('/topics/list');
    expect(url.searchParams.get('keyword')).toBe('动画 100%+');
  } finally {
    await c.close();
  }
});
it.each([
  [
    'content-length',
    async () => response('big', 200, { 'content-length': '100' }),
    'RESPONSE_TOO_LARGE',
  ],
  ['stream bytes', async () => response('x'.repeat(100)), 'RESPONSE_TOO_LARGE'],
  [
    'wrong content',
    async () => response('{}', 200, { 'content-type': 'application/json' }),
    'PARSE_ERROR',
  ],
  [
    'external redirect',
    async () => response('', 302, { location: 'http://127.0.0.1/private' }),
    'UPSTREAM_BLOCKED',
  ],
] as const)('rejects %s', async (_name, fetch, code) => {
  const c = createDMHYClient({ fetch, maxResponseBytes: 10 });
  try {
    await expect(c.getList()).rejects.toMatchObject({ code });
  } finally {
    await c.close();
  }
});
it('follows only bounded same-origin redirects', async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementationOnce(async () =>
      response('', 302, { location: '/topics/list?keyword=redirected' }),
    )
    .mockImplementation(async () => response());
  const c = createDMHYClient({ fetch });
  try {
    expect((await c.getList()).data).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(new URL(String(fetch.mock.calls[1]?.[0])).origin).toBe('https://share.dmhy.org');
  } finally {
    await c.close();
  }
  const loop = createDMHYClient({
    fetch: async () => response('', 302, { location: '/topics/list' }),
  });
  try {
    await expect(loop.getList()).rejects.toMatchObject({ code: 'UPSTREAM_STATUS' });
  } finally {
    await loop.close();
  }
});
it('cancels a stalled response stream on timeout', async () => {
  vi.useFakeTimers();
  const cancel = vi.fn();
  const c = createDMHYClient({
    timeoutMs: 10,
    fetch: async () =>
      new Response(new ReadableStream({ cancel }), { headers: { 'content-type': 'text/html' } }),
  });
  const pending = expect(c.getList()).rejects.toMatchObject({ code: 'UPSTREAM_TIMEOUT' });
  await vi.advanceTimersByTimeAsync(10);
  await pending;
  expect(cancel).toHaveBeenCalled();
  await c.close();
  expect(vi.getTimerCount()).toBe(0);
});

it.each([
  [503, { 'content-type': 'text/html' }, 'UPSTREAM_STATUS'],
  [200, { 'content-type': 'application/json' }, 'PARSE_ERROR'],
  [200, { 'content-type': 'text/html', 'content-length': '100' }, 'RESPONSE_TOO_LARGE'],
  [302, { location: 'http://127.0.0.1/private' }, 'UPSTREAM_BLOCKED'],
] as const)(
  'does not await hanging body cancellation on status %s (%s)',
  async (status, headers, code) => {
    vi.useFakeTimers();
    const cancel = vi.fn(() => new Promise<void>(() => {}));
    const c = createDMHYClient({
      timeoutMs: 10,
      totalTimeoutMs: 20,
      maxResponseBytes: 10,
      fetch: async () => new Response(new ReadableStream({ cancel }), { status, headers }),
    });
    let outcome: unknown;
    const pending = c.getList().catch((error: unknown) => {
      outcome = error;
    });
    try {
      await vi.advanceTimersByTimeAsync(50);
      expect(outcome).toMatchObject({ code });
      expect(cancel).toHaveBeenCalledOnce();
    } finally {
      await c.close();
      await pending;
    }
    expect(vi.getTimerCount()).toBe(0);
  },
);

it('follows same-origin redirects without waiting for canceled bodies', async () => {
  const cancel = vi.fn(() => new Promise<void>(() => {}));
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementationOnce(
      async () =>
        new Response(new ReadableStream({ cancel }), {
          status: 302,
          headers: { location: '/topics/list' },
        }),
    )
    .mockImplementation(async () => response());
  const c = createDMHYClient({ fetch, timeoutMs: 10, totalTimeoutMs: 20 });
  try {
    expect((await c.getList()).data).toHaveLength(1);
    expect(cancel).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledTimes(2);
  } finally {
    await c.close();
  }
});

it.each(['reject', 'hang'] as const)(
  'preserves errors when body cancellation will %s',
  async (behavior) => {
    const cancel = vi.fn(() =>
      behavior === 'reject'
        ? Promise.reject(new Error('cleanup failed'))
        : new Promise<void>(() => {}),
    );
    const c = createDMHYClient({
      maxResponseBytes: 10,
      fetch: async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new Uint8Array(11));
            },
            cancel,
          }),
          { headers: { 'content-type': 'text/html' } },
        ),
    });
    try {
      await expect(c.getList()).rejects.toMatchObject({ code: 'RESPONSE_TOO_LARGE' });
      expect(cancel).toHaveBeenCalledOnce();
    } finally {
      await c.close();
    }
  },
);

it('can time out and close after a redirect whose body cancellation never settles', async () => {
  vi.useFakeTimers();
  const cancel = vi.fn(() => new Promise<void>(() => {}));
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementationOnce(
      async () =>
        new Response(new ReadableStream({ cancel }), {
          status: 302,
          headers: { location: '/topics/list' },
        }),
    )
    .mockImplementation(() => new Promise<Response>(() => {}));
  const c = createDMHYClient({ fetch, timeoutMs: 10, totalTimeoutMs: 20 });
  const pending = expect(c.getList()).rejects.toMatchObject({ code: 'UPSTREAM_TIMEOUT' });
  await vi.advanceTimersByTimeAsync(10);
  await pending;
  await c.close();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(cancel).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it('can explicitly close a stalled response even if cancel never settles', async () => {
  vi.useFakeTimers();
  const cancel = vi.fn(() => new Promise<void>(() => {}));
  const c = createDMHYClient({
    fetch: async () =>
      new Response(new ReadableStream({ cancel }), {
        headers: { 'content-type': 'text/html' },
      }),
  });
  const pending = expect(c.getList()).rejects.toMatchObject({ code: 'CLOSED' });
  await vi.advanceTimersByTimeAsync(0);
  await c.close();
  await pending;
  expect(cancel).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});
