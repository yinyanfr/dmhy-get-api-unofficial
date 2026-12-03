import { afterEach, expect, it, vi } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'node:fs';
import { load } from 'cheerio';
import { createDMHYClient, DMHYError } from '../src/index.js';
import { createDMHYApp, readServerConfig } from '../src/http/index.js';
import type { DMHYClient } from '../src/types.js';
import { response } from './helpers.js';

const clients: DMHYClient[] = [];
function setup(options: Partial<Parameters<typeof createDMHYApp>[0]> = {}) {
  const fetch = vi.fn(async () => response());
  const client = createDMHYClient({ fetch, minIntervalMs: 0 });
  clients.push(client);
  return { app: createDMHYApp({ client, ...options }), fetch, client };
}
afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
});

it('serves compatible responses through the shared client and compiled-independent docs', async () => {
  const { app, fetch } = setup();
  const first = await request(app).get('/api/list?keyword=%E5%8A%A8%E7%94%BB%20100%25').expect(200);
  expect(first.body.data[0].title).toBe('测试 动画 & title');
  expect(first.body.meta.cache).toBe('miss');
  await request(app).get('/api/list?keyword=%E5%8A%A8%E7%94%BB%20100%25').expect(200);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(
    (await request(app).get('/api/options').expect(200)).body.data.categories.length,
  ).toBeGreaterThan(0);
  await request(app).get('/healthz').expect(200);
  await request(app)
    .get('/api/doc')
    .expect(200)
    .expect((res) => expect(res.body.openapi).toBe('3.1.0'));
  await request(app).get('/swagger').expect(200);
  await request(app).get('/swagger/assets/swagger-ui.css').expect(200);
  await request(app).get('/unknown').expect(404);
  await request(app).post('/api/list').expect(405);
  expect(fetch).toHaveBeenCalledTimes(1);
});
it.each([
  'keyword=%',
  'keyword=%FF',
  'keyword[]=a',
  'keyword=a&keyword=b',
  'page=0',
  'order=oops',
  'url=x',
])('rejects %s without upstream requests', async (query) => {
  const { app, fetch } = setup();
  await request(app)
    .get('/api/list?' + query)
    .expect(400);
  expect(fetch).not.toHaveBeenCalled();
});
it('enforces visitor limits even on cache hits, does not trust spoofed IPs', async () => {
  const { app } = setup({ rateLimit: { max: 1 } });
  await request(app).get('/api/options').set('X-Forwarded-For', '1.2.3.4').expect(200);
  await request(app)
    .get('/api/options')
    .set('X-Forwarded-For', '5.6.7.8')
    .expect(429)
    .expect('Retry-After', /\d+/);
  await request(app).get('/healthz').expect(200);
});
it('bounds the visitor store and expires entries', async () => {
  let time = 0;
  const { app } = setup({
    trustProxy: ['loopback'],
    now: () => time,
    rateLimit: { max: 1, maxKeys: 1, windowMs: 10 },
  });
  await request(app).get('/api/options').set('X-Forwarded-For', '1.1.1.1').expect(200);
  await request(app).get('/api/options').set('X-Forwarded-For', '2.2.2.2').expect(503);
  time = 10;
  await request(app).get('/api/options').set('X-Forwarded-For', '2.2.2.2').expect(200);
});
it('uses explicit CORS, safe logs and request IDs', async () => {
  const logger = vi.fn();
  const { app } = setup({ corsOrigins: ['https://allowed.test'], logger });
  await request(app)
    .get('/api/list?keyword=secret')
    .set('Origin', 'https://allowed.test')
    .expect('Access-Control-Allow-Origin', 'https://allowed.test');
  const denied = await request(app).get('/api/options').set('Origin', 'https://denied.test');
  expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  expect(denied.headers['x-request-id']).toBeTruthy();
  expect(JSON.stringify(logger.mock.calls)).not.toContain('secret');
});
it.each([
  ['NETWORK_ERROR', 502],
  ['PARSE_ERROR', 502],
  ['UPSTREAM_TIMEOUT', 504],
  ['OVERLOADED', 503],
  ['COOLDOWN', 503],
] as const)('maps %s to %s without leaking details', async (code, status) => {
  const client: DMHYClient = {
    getTopic: async () => {
      throw new DMHYError('TOPIC_NOT_FOUND', '资源不存在');
    },
    getList: async () => {
      throw new DMHYError(code, 'safe', 1000);
    },
    getOptions: async () => {
      throw new Error('private stack');
    },
    close: async () => {},
  };
  const app = createDMHYApp({ client });
  const res = await request(app).get('/api/list').expect(status);
  expect(res.body.error.code).toBe(code);
  expect(res.body.requestId).toBeTruthy();
  expect(JSON.stringify(res.body)).not.toContain('stack');
  const unknown = await request(app).get('/api/options').expect(500);
  expect(JSON.stringify(unknown.body)).not.toContain('private');
});
it('validates environment rather than silently accepting unsafe values', () => {
  expect(readServerConfig({}).port).toBe(20226);
  expect(() => readServerConfig({ PORT: 'oops' })).toThrow();
  expect(() => readServerConfig({ TRUST_PROXY: 'true' })).toThrow();
  expect(() => readServerConfig({ CORS_ORIGINS: 'https://site.test/path' })).toThrow();
});

const topicSlug = '732031_Seitokai_ni_mo_Ana_wa_Aru%21_08_1080p';
it('returns HTTP 200 with a missing-name reason and no files for an incomplete file list', async () => {
  const html = readFileSync(
    new URL('./fixtures/topic-missing-file-name.html', import.meta.url),
    'utf8',
  );
  const { app } = topicSetup(200, html);
  const first = await request(app).get(`/api/topic/${topicSlug}`).expect(200);
  expect(first.body.data.filesUnavailableReason).toBe('missing-name');
  expect(first.body.data).not.toHaveProperty('files');
  expect(first.body.data.title).toBe('有效的资源标题');
  expect(first.body.data.description).toHaveLength(1);
  expect(first.body.data.magnet).toBeDefined();
  const cached = await request(app).get(`/api/topic/${topicSlug}`).expect(200);
  expect(cached.body.meta.cache).toBe('hit');
  expect(cached.body.data).toEqual(first.body.data);
  const doc = (await request(app).get('/api/doc').expect(200)).body;
  expect(doc.components.schemas.Topic.allOf[1].properties.filesUnavailableReason.enum).toEqual([
    'missing-name',
  ]);
});

function topicSetup(status = 200, body?: string) {
  const topicHTML = readFileSync(new URL('./fixtures/topic-single.html', import.meta.url), 'utf8');
  const fetch = vi.fn(async () => response(body ?? topicHTML, status));
  const client = createDMHYClient({ fetch, minIntervalMs: 0 });
  clients.push(client);
  const logger = vi.fn();
  return { app: createDMHYApp({ client, logger }), fetch, logger };
}

it('serves standalone details, HEAD, method errors, and safe route-template logs', async () => {
  const { app, fetch, logger } = topicSetup();
  const first = await request(app).get(`/api/topic/${topicSlug}`).expect(200);
  expect(first.body.data.id).toBe(topicSlug);
  expect(first.body.data.imagePolicy).toBe('unsupported');
  expect(first.body.meta.cache).toBe('miss');
  await request(app)
    .get(`/api/topic/${topicSlug.replace('%21', '!')}`)
    .expect(200);
  await request(app).head(`/api/topic/${topicSlug}`).expect(200);
  await request(app).post(`/api/topic/${topicSlug}`).expect(405).expect('Allow', 'GET, HEAD');
  expect(fetch).toHaveBeenCalledOnce();
  const logs = JSON.stringify(logger.mock.calls);
  expect(logs).toContain('/api/topic/:slug');
  expect(logs).not.toContain('732031');
  expect(logs).not.toContain('magnet:');
  const doc = (await request(app).get('/api/doc').expect(200)).body;
  expect(doc.paths['/api/topic/{slug}'].get.responses['404']).toBeDefined();
  const element = doc.components.schemas.TopicContentNode.oneOf.find(
    (schema: { properties: { type: { const: string } } }) =>
      schema.properties.type.const === 'element',
  );
  expect(element.properties.tag.enum).toContain('container');
});

it.each(['123_%', '123_%FF', '123_%2521', '123_%2F', '123_a%3Fx', '123_a?url=https://evil.test'])(
  'rejects malformed or double-encoded HTTP slug %s before fetching',
  async (slug) => {
    const { app, fetch } = topicSetup();
    await request(app).get(`/api/topic/${slug}`).expect(400);
    expect(fetch).not.toHaveBeenCalled();
  },
);

it.each([
  [404, 404, 'TOPIC_NOT_FOUND'],
  [403, 502, 'UPSTREAM_BLOCKED'],
  [503, 502, 'UPSTREAM_STATUS'],
] as const)('maps upstream detail status %s to HTTP %s', async (upstream, status, code) => {
  const { app } = topicSetup(upstream);
  const res = await request(app).get(`/api/topic/${topicSlug}`).expect(status);
  expect(res.body.error.code).toBe(code);
  expect(JSON.stringify(res.body)).not.toContain(topicSlug);
});

it('passes HTTP consumer disconnects to the shared topic request', async () => {
  let signal: AbortSignal | undefined;
  let ready!: () => void;
  const started = new Promise<void>((resolve) => {
    ready = resolve;
  });
  const client = createDMHYClient({
    fetch: async (_url, options) => {
      signal = options?.signal as AbortSignal;
      ready();
      return new Promise(() => {});
    },
  });
  clients.push(client);
  const app = createDMHYApp({ client });
  const pending = request(app).get(`/api/topic/${topicSlug}`);
  pending.end(() => {});
  await started;
  pending.abort();
  await vi.waitFor(() => expect(signal?.aborted).toBe(true));
});

it('maps a positively identified upstream 200 missing-topic panel to HTTP 404', async () => {
  const missing = readFileSync(new URL('./fixtures/topic-not-found.html', import.meta.url), 'utf8');
  const { app } = topicSetup(200, missing);
  const res = await request(app).get(`/api/topic/${topicSlug}`).expect(404);
  expect(res.body.error.code).toBe('TOPIC_NOT_FOUND');
});

it('maps unrecognized file-list content to HTTP 502, not a successful empty list', async () => {
  const $ = load(readFileSync(new URL('./fixtures/topic-single.html', import.meta.url), 'utf8'));
  $('.file_list').html('<ul><p>File listing temporarily unavailable</p></ul>');
  const { app } = topicSetup(200, $.html());
  const res = await request(app).get(`/api/topic/${topicSlug}`).expect(502);
  expect(res.body.error.code).toBe('PARSE_ERROR');
  expect(res.body.data).toBeUndefined();
});
