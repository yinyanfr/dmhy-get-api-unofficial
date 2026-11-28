import { afterEach, expect, it, vi } from 'vitest';
import request from 'supertest';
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
