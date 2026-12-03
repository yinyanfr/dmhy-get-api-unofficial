import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';

const root = new URL('../', import.meta.url);
const docker = (args) =>
  execFileSync('docker', args, { encoding: 'utf8', cwd: root, timeout: 120_000 });
// Local only: no pushes. All cleanup targets the exact container created here.
console.log(docker(['build', '-t', 'dmhy-api:local', '.']));
const id = docker(['run', '--rm', '-d', '-p', '127.0.0.1::20226', 'dmhy-api:local']).trim();
const logs = spawn('docker', ['logs', '--follow', id], { stdio: ['ignore', 'pipe', 'pipe'] });
const watchdog = setTimeout(() => logs.kill(), 15_000);
try {
  await new Promise((resolve, reject) => {
    let output = '';
    logs.stdout.on('data', (chunk) => {
      output += chunk;
      if (output.includes('"listening"')) resolve();
    });
    logs.once('exit', () => reject(new Error('Container failed to become ready')));
    logs.once('error', reject);
  });
  const info = JSON.parse(docker(['inspect', id]))[0];
  const port = info.NetworkSettings.Ports['20226/tcp'][0].HostPort;
  assert.equal(docker(['exec', id, 'id', '-u']).trim(), '1000');
  for (const [path, status] of [
    ['/healthz', 200],
    ['/api/options', 200],
    ['/api/doc', 200],
    ['/swagger', 200],
    ['/missing', 404],
    ['/api/topic/invalid', 400],
  ]) {
    const response = await fetch('http://127.0.0.1:' + port + path);
    assert.equal(response.status, status, path);
    await response.arrayBuffer();
  }
  console.log(
    'Docker: non-root runtime, health, static options, docs, invalid topic and 404 OK (no upstream fetch)',
  );
} finally {
  clearTimeout(watchdog);
  if (logs.exitCode === null && logs.signalCode === null) {
    const exited = once(logs, 'exit');
    logs.kill();
    await exited.catch(() => {});
  }
  console.log(docker(['stop', '--timeout', '15', id]).trim());
}
