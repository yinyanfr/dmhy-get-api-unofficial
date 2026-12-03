import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import cors from 'cors';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { DMHYError } from '../errors.js';
import { parseHTTPQuery } from '../query.js';
import { normalizeTopicSlug } from '../topic.js';
import type { DMHYClient } from '../types.js';

export interface HTTPLog {
  event: 'request';
  requestId: string;
  method: string;
  route: string;
  status: number;
  durationMs: number;
}

export interface AppOptions {
  client: DMHYClient;
  corsOrigins?: string[];
  /** Explicit addresses/subnets only; never blindly trust arbitrary proxy headers. */
  trustProxy?: string[];
  rateLimit?: { max?: number; windowMs?: number; maxKeys?: number };
  logger?: (event: HTTPLog) => void;
  now?: () => number;
}

const codes: Record<string, number> = {
  INVALID_QUERY: 400,
  TOPIC_NOT_FOUND: 404,
  NETWORK_ERROR: 502,
  UPSTREAM_TIMEOUT: 504,
  UPSTREAM_STATUS: 502,
  UPSTREAM_BLOCKED: 502,
  RESPONSE_TOO_LARGE: 502,
  PARSE_ERROR: 502,
  OVERLOADED: 503,
  COOLDOWN: 503,
  ABORTED: 499,
  CLOSED: 503,
};

export function createDMHYRouter(client: DMHYClient): express.Router {
  const router = express.Router();
  router.get('/list', async (req, res) => {
    const controller = new AbortController();
    const abort = () => {
      if (!res.writableEnded) controller.abort();
    };
    res.on('close', abort);
    try {
      const result = await client.getList(parseHTTPQuery(req.originalUrl), {
        signal: controller.signal,
      });
      if (!controller.signal.aborted) res.json(result);
    } finally {
      res.removeListener('close', abort);
    }
  });
  router.get('/options', async (_req, res) => {
    res.json(await client.getOptions());
  });
  router.get('/topic/:slug', async (req, res) => {
    // Express already decodes params. Validate the raw segment instead, exactly
    // once, so double-encoded separators/percent escapes are never accepted.
    const slug = normalizeTopicSlug(req.url.slice('/topic/'.length));
    const controller = new AbortController();
    const abort = () => {
      if (!res.writableEnded) controller.abort();
    };
    res.on('close', abort);
    try {
      const result = await client.getTopic(slug, { signal: controller.signal });
      if (!controller.signal.aborted) res.json(result);
    } finally {
      res.removeListener('close', abort);
    }
  });
  router.all(['/list', '/options', '/topic/:slug'], (_req, res) => {
    res
      .set('Allow', 'GET, HEAD')
      .status(405)
      .json({
        error: { code: 'METHOD_NOT_ALLOWED', message: '不支持此方法' },
        requestId: res.locals.requestId,
      });
  });
  return router;
}

export function createDMHYApp(options: AppOptions): express.Express {
  const app = express();
  const now = options.now ?? Date.now;
  const max = options.rateLimit?.max ?? 60;
  const windowMs = options.rateLimit?.windowMs ?? 60_000;
  const maxKeys = options.rateLimit?.maxKeys ?? 10_000;
  if (![max, windowMs, maxKeys].every((n) => Number.isSafeInteger(n) && n > 0))
    throw new TypeError('Invalid HTTP rate limits');
  const visitors = new Map<string, { count: number; until: number }>();
  app.disable('x-powered-by');
  app.set('query parser', false);
  app.set('trust proxy', options.trustProxy ?? false);
  app.use((req, res, next) => {
    const requestId = randomUUID();
    const start = now();
    res.locals.requestId = requestId;
    res.set({
      'X-Request-Id': requestId,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    });
    res.on('finish', () => {
      // Never log the raw URL, query, IP or search term.
      try {
        options.logger?.({
          event: 'request',
          requestId,
          method: req.method,
          route:
            req.route?.path === '/topic/:slug'
              ? '/api/topic/:slug'
              : ['/api/list', '/api/options', '/healthz', '/api/doc'].includes(req.path)
                ? req.path
                : 'other',
          status: res.statusCode,
          durationMs: now() - start,
        });
      } catch {
        /* Logging is best effort. */
      }
    });
    next();
  });
  app.use(
    cors({
      origin: options.corsOrigins?.includes('*') ? '*' : (options.corsOrigins ?? []),
      methods: ['GET', 'HEAD', 'OPTIONS'],
      credentials: false,
    }),
  );
  app.get('/healthz', (_req, res) => {
    res.json({ status: 'ok' });
  });
  const limiter: RequestHandler = (req, res, next) => {
    const time = now();
    const key = req.ip ?? req.socket.remoteAddress ?? 'unknown';
    let entry = visitors.get(key);
    if (entry && entry.until <= time) {
      visitors.delete(key);
      entry = undefined;
    }
    if (!entry) {
      // Bounded store: do not evict live IPs, which would let attackers reset limits.
      if (visitors.size >= maxKeys) {
        for (const [ip, value] of visitors) if (value.until <= time) visitors.delete(ip);
      }
      if (visitors.size >= maxKeys) {
        res
          .set('Retry-After', String(Math.ceil(windowMs / 1000)))
          .status(503)
          .json({
            error: { code: 'OVERLOADED', message: '访客限流存储已满' },
            requestId: res.locals.requestId,
          });
        return;
      }
      entry = { count: 0, until: time + windowMs };
      visitors.set(key, entry);
    }
    entry.count++;
    if (entry.count > max) {
      res
        .set('Retry-After', String(Math.max(1, Math.ceil((entry.until - time) / 1000))))
        .status(429)
        .json({
          error: { code: 'RATE_LIMITED', message: '请求过于频繁' },
          requestId: res.locals.requestId,
        });
      return;
    }
    next();
  };
  app.use('/api', limiter);
  const document = JSON.parse(
    readFileSync(new URL('../../docs/openapi.json', import.meta.url), 'utf8'),
  ) as object;
  app.get('/api/doc', (_req, res) => {
    res.json(document);
  });
  const require = createRequire(import.meta.url);
  const swaggerDirectory = dirname(require.resolve('swagger-ui-dist/package.json'));
  app.get(['/swagger', '/swagger/'], (_req, res) => {
    res
      .type('html')
      .send(
        '<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>DMHY API</title><link rel="stylesheet" href="/swagger/assets/swagger-ui.css"></head><body><div id="swagger-ui"></div><script src="/swagger/assets/swagger-ui-bundle.js"></script><script src="/swagger/init.js"></script></body></html>',
      );
  });
  app.get('/swagger/init.js', (_req, res) => {
    res.type('js').send('SwaggerUIBundle({url:"/api/doc",dom_id:"#swagger-ui"});');
  });
  app.use('/swagger/assets', express.static(swaggerDirectory, { index: false, dotfiles: 'deny' }));
  app.use('/api', createDMHYRouter(options.client));
  app.use((_req, res) => {
    res.status(404).json({
      error: { code: 'NOT_FOUND', message: '接口不存在' },
      requestId: res.locals.requestId,
    });
  });
  const errorHandler: ErrorRequestHandler = (rawError: unknown, _req, res, _next) => {
    if (res.headersSent || res.destroyed) return;
    const error =
      rawError instanceof URIError ? new DMHYError('INVALID_QUERY', '请求编码无效') : rawError;
    const known = error instanceof DMHYError;
    const status = known ? (codes[error.code] ?? 500) : 500;
    if (known && error.retryAfterMs !== undefined) {
      res.set('Retry-After', String(Math.max(1, Math.ceil(error.retryAfterMs / 1000))));
    }
    res.status(status).json({
      error: {
        code: known ? error.code : 'INTERNAL_ERROR',
        message: known ? error.message : '服务内部错误',
      },
      requestId: res.locals.requestId,
    });
  };
  app.use(errorHandler);
  return app;
}
