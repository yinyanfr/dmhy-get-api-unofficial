import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:net';
import { once } from 'node:events';

const root = resolve(import.meta.dirname, '..');
const directory = mkdtempSync(join(tmpdir(), 'dmhy-package-'));
const run = (command, args, cwd = directory) =>
  execFileSync(command, args, {
    cwd,
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, SCARF_ANALYTICS: 'false' },
  });
const packed = JSON.parse(run('npm', ['pack', '--json', '--pack-destination', directory], root))[0];
if (packed.files.some((file) => /^(src|test|node_modules)\//.test(file.path)))
  throw new Error('Source/test files leaked into package');
writeFileSync(join(directory, 'package.json'), JSON.stringify({ type: 'module', private: true }));
console.log(
  run('npm', [
    'install',
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
    join(directory, packed.filename),
  ]),
);
writeFileSync(
  join(directory, 'fixture.html'),
  readFileSync(join(root, 'test/fixtures/legacy-list.html')),
);
writeFileSync(
  join(directory, 'topic.html'),
  readFileSync(join(root, 'test/fixtures/topic-single.html')),
);
writeFileSync(
  join(directory, 'consumer.mjs'),
  `
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Server } from 'node:net';
let calls = 0;
globalThis.fetch = () => { throw new Error('Import must not fetch'); };
const listen = Server.prototype.listen;
Server.prototype.listen = () => { throw new Error('Import must not listen'); };
const { createDMHYClient, parseDMHYList, parseDMHYTopic, normalizeTopicSlug } = await import('dmhy-get-api-unofficial');
const { createDMHYApp } = await import('dmhy-get-api-unofficial/http');
Server.prototype.listen = listen;
const html = readFileSync(new URL('./fixture.html', import.meta.url), 'utf8');
const topicHTML = readFileSync(new URL('./topic.html', import.meta.url), 'utf8');
const slug = normalizeTopicSlug('732031_Seitokai_ni_mo_Ana_wa_Aru!_08_1080p');
assert.equal(parseDMHYList(html).length, 80);
assert.equal(parseDMHYTopic(topicHTML, slug).infoHash, '07d385c0c62528212dd10fe3fcf3604049d6fae7');
const blocks = parseDMHYTopic(
  '<div class="topic-main"><div class="topic-title"><h3>Example</h3></div><div class="topic-nfo"><div><p>Text</p></div></div></div>',
  slug,
).description;
assert.equal(blocks[0].tag, 'container');
assert.equal(blocks[0].children[0].tag, 'paragraph');
const missingName = parseDMHYTopic(
  '<div class="topic-main"><div class="topic-title"><h3>Example</h3></div><div class="topic-nfo">Text</div><div class="resource-detail"><div class="file_list"><ul><li><img alt="not-a-name"><span class="bt_file_size">1GB</span></li></ul></div></div></div>',
  slug,
);
assert.equal(missingName.files, undefined);
assert.equal(missingName.filesUnavailableReason, 'missing-name');
const client = createDMHYClient({ minIntervalMs: 0, fetch: async (url) => {
  calls++;
  return new Response(String(url).includes('/topics/view/') ? topicHTML : html, {headers:{'content-type':'text/html'}});
}});
assert.equal((await client.getList()).data.length, 80);
assert.equal((await client.getList()).meta.cache, 'hit');
assert.equal(calls, 1);
const topic = await client.getTopic(slug);
assert.equal(topic.data.imagePolicy, 'unsupported');
assert.equal(topic.data.files.length, 1);
assert.equal((await client.getTopic(slug)).meta.cache, 'hit');
assert.equal(calls, 2);
assert.ok((await client.getOptions()).data.groups.length);
assert.equal(typeof createDMHYApp({client}), 'function');
await client.close();
console.log('Packed Node imports, mock query, JSON and HTTP factory: OK');
`,
);
console.log(run(process.execPath, ['consumer.mjs']));
writeFileSync(
  join(directory, 'consumer.ts'),
  `
import { createDMHYClient, type DMHYClient, type DMHYItem, type ListResult, type TopicResult, type TopicContentNode, type DMHYTopic } from 'dmhy-get-api-unofficial';
import { createDMHYApp, type AppOptions } from 'dmhy-get-api-unofficial/http';
const client: DMHYClient = createDMHYClient();
const config: AppOptions = { client };
const container: TopicContentNode = { type: 'element', tag: 'container', children: [] };
void container;
createDMHYApp(config);
async function query(): Promise<DMHYItem[]> {
  const result: ListResult = await client.getList({ keyword: '动画' });
  return result.data;
}
void query;
async function topic(): Promise<DMHYTopic> {
  const result: TopicResult = await client.getTopic('123_example', { signal: new AbortController().signal });
  const content: TopicContentNode[] = result.data.description;
  const reason: 'missing-name' | undefined = result.data.filesUnavailableReason;
  console.log(reason);
  for (const node of content) {
    if (node.type === 'image') {
      const unsupported: 'unsupported' = node.status;
      console.log(unsupported, node.alt);
    }
  }
  return result.data;
}
void topic;
`,
);
console.log(
  run(process.execPath, [
    join(root, 'node_modules/typescript/bin/tsc'),
    '--noEmit',
    '--strict',
    '--module',
    'NodeNext',
    '--moduleResolution',
    'NodeNext',
    '--target',
    'ES2023',
    'consumer.ts',
  ]),
);
const reservation = createServer();
reservation.listen(0, '127.0.0.1');
await once(reservation, 'listening');
const port = reservation.address().port;
await new Promise((resolve) => reservation.close(resolve));
const server = spawn(process.execPath, ['node_modules/dmhy-get-api-unofficial/dist/server.js'], {
  cwd: directory,
  env: { ...process.env, HOST: '127.0.0.1', PORT: String(port) },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let output = '';
server.stdout.on('data', (data) => {
  output += data;
});
server.stderr.on('data', (data) => {
  output += data;
});
const exited = once(server, 'exit');
const watchdog = setTimeout(() => server.kill('SIGKILL'), 15_000);
try {
  await new Promise((resolve, reject) => {
    server.stdout.on('data', () => {
      if (output.includes('"listening"')) resolve();
    });
    server.once('exit', () => reject(new Error('Server exited before listening: ' + output)));
    server.once('error', reject);
  });
  for (const [path, expected] of [
    ['/healthz', 200],
    ['/api/options', 200],
    ['/api/doc', 200],
    ['/swagger', 200],
    ['/swagger/assets/swagger-ui.css', 200],
    ['/missing', 404],
    ['/api/topic/invalid', 400],
  ]) {
    const response = await fetch('http://127.0.0.1:' + port + path);
    if (response.status !== expected) throw new Error('Packed service failed: ' + path);
    await response.arrayBuffer();
  }
  server.kill('SIGTERM');
  const [code] = await exited;
  if (code !== 0) throw new Error('Service did not shut down cleanly: ' + output);
  console.log('Packed standalone service and graceful SIGTERM: OK');
} finally {
  clearTimeout(watchdog);
  if (server.exitCode === null && server.signalCode === null) {
    server.kill('SIGTERM');
    await exited;
  }
}
console.log('Tarball: ' + join(directory, packed.filename));
console.log('Consumer retained for inspection: ' + directory);
