import { abortError, DMHYError } from '../errors.js';
import type { NormalizedQuery } from '../types.js';
import { topicURL } from '../topic.js';

export const UPSTREAM_ORIGIN = 'https://share.dmhy.org';

/** Cleanup must not delay a result, redirect, timeout, or client shutdown. */
function cancelBody(body: ReadableStream<Uint8Array> | null): void {
  if (body) void body.cancel().catch(() => {});
}

/** Also bounds an injected transport that ignores AbortSignal. */
export function withSignal<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason ?? abortError());
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason ?? abortError());
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

export interface TransportOptions {
  fetch: typeof globalThis.fetch;
  maxResponseBytes: number;
  now: () => number;
}

export type UpstreamRequest =
  { kind: 'list'; query: NormalizedQuery } | { kind: 'topic'; slug: string };

export function upstreamURL(query: NormalizedQuery): URL {
  const url = new URL('/topics/list', UPSTREAM_ORIGIN);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, String(value));
  return url;
}

export async function fetchHTML(
  request: UpstreamRequest,
  signal: AbortSignal,
  options: TransportOptions,
): Promise<string> {
  let url = request.kind === 'list' ? upstreamURL(request.query) : topicURL(request.slug);
  const originalPath = url.pathname;
  try {
    for (let redirects = 0; redirects <= 3; redirects++) {
      const response = await withSignal(
        options.fetch(url, {
          redirect: 'manual',
          signal,
          headers: {
            accept: 'text/html',
            'user-agent':
              'dmhy-get-api-unofficial/2.1 (+https://github.com/yinyanfr/dmhy-get-api-unofficial)',
          },
        }),
        signal,
      );
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        cancelBody(response.body);
        const location = response.headers.get('location');
        if (!location || redirects === 3) throw new DMHYError('UPSTREAM_STATUS', '上游重定向异常');
        url = new URL(location, url);
        if (url.origin !== UPSTREAM_ORIGIN || url.username || url.password) {
          throw new DMHYError('UPSTREAM_BLOCKED', '上游重定向目标不被允许');
        }
        // A topic request must not silently turn into a login page or another resource.
        if (request.kind === 'topic' && (url.pathname !== originalPath || url.search || url.hash))
          throw new DMHYError('UPSTREAM_BLOCKED', '上游详情重定向目标不被允许');
        continue;
      }
      if (!response.ok) {
        cancelBody(response.body);
        if (request.kind === 'topic' && [404, 410].includes(response.status))
          throw new DMHYError('TOPIC_NOT_FOUND', '资源不存在', undefined, response.status);
        const raw = response.headers.get('retry-after');
        const retryAfter = raw
          ? /^\d+$/.test(raw)
            ? Number(raw) * 1000
            : Math.max(0, Date.parse(raw) - options.now())
          : undefined;
        throw new DMHYError(
          response.status === 403 || (request.kind === 'topic' && response.status === 401)
            ? 'UPSTREAM_BLOCKED'
            : 'UPSTREAM_STATUS',
          '上游返回异常状态',
          Number.isFinite(retryAfter) ? retryAfter : undefined,
          response.status,
        );
      }
      if (!/text\/html|application\/xhtml\+xml/i.test(response.headers.get('content-type') ?? '')) {
        cancelBody(response.body);
        throw new DMHYError('PARSE_ERROR', '上游响应不是 HTML');
      }
      if (Number(response.headers.get('content-length')) > options.maxResponseBytes) {
        cancelBody(response.body);
        throw new DMHYError('RESPONSE_TOO_LARGE', '上游响应超过大小限制');
      }
      if (!response.body) throw new DMHYError('PARSE_ERROR', '上游响应为空');
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let bytes = 0;
      try {
        while (true) {
          const part = await withSignal(reader.read(), signal);
          if (part.done) break;
          bytes += part.value.byteLength;
          if (bytes > options.maxResponseBytes)
            throw new DMHYError('RESPONSE_TOO_LARGE', '上游响应超过大小限制');
          chunks.push(part.value);
        }
      } finally {
        // Cancel on limits/errors as well as abort; do not retain a network stream.
        void reader.cancel().catch(() => {});
        reader.releaseLock();
      }
      return Buffer.concat(chunks).toString('utf8');
    }
    throw new DMHYError('UPSTREAM_STATUS', '上游重定向异常');
  } catch (error) {
    if (signal.aborted) throw signal.reason ?? abortError();
    if (error instanceof DMHYError) throw error;
    throw new DMHYError('NETWORK_ERROR', '无法连接上游');
  }
}
