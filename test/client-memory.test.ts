import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';

it('does not retain canceled caller signals while the shared request is still pending', () => {
  // Isolate the heap and expose GC only in this subprocess. A request that stays
  // alive must not retain canceled subscribers just because its Promise is pending.
  const output = execFileSync(
    process.execPath,
    [
      '--expose-gc',
      '--import',
      'tsx',
      '--input-type=module',
      '-e',
      `
      import assert from 'node:assert/strict';
      import { queryObjects } from 'node:v8';
      import { setImmediate } from 'node:timers/promises';
      import { createDMHYClient } from ${JSON.stringify(new URL('../src/index.ts', import.meta.url).href)};
      const client = createDMHYClient({
        maxWaitersPerKey: 2,
        fetch: () => new Promise(() => {}),
      });
      const active = client.getList().catch(() => {});
      try {
        const baseline = queryObjects(AbortSignal, { format: 'count' });
        for (let index = 0; index < 1000; index++) {
          const controller = new AbortController();
          const pending = client.getList({}, { signal: controller.signal }).catch((error) => {
            assert.equal(error.code, 'ABORTED');
          });
          controller.abort();
          await pending;
        }
        await setImmediate();
        globalThis.gc();
        const retained = queryObjects(AbortSignal, { format: 'count' });
        assert.ok(retained <= baseline + 2, 'Canceled signals retained: ' + (retained - baseline));
        console.log('Canceled subscriber signals released before flight settlement');
      } finally {
        await client.close();
        await active;
      }
    `,
    ],
    { encoding: 'utf8', timeout: 15_000, stdio: 'pipe' },
  );
  expect(output).toContain('Canceled subscriber signals released before flight settlement');
}, 20_000);
