import { setTimeout as delay } from 'node:timers/promises';
import {
  createDMHYClient,
  parseAdvancedSearchOptions,
  parseDMHYSearchOptions,
} from '../src/index.js';

// Explicit command only. Never included in npm test or default CI.
const client = createDMHYClient({
  minIntervalMs: 3000,
  onEvent: (event) => console.log(JSON.stringify(event)),
});
try {
  const queries = [
    {},
    { keyword: '动画', sort_id: 2, order: 'date-desc' as const },
    { keyword: '动画', page: 2, order: 'date-asc' as const },
    { team_id: 657, user_id: 689653 },
    { keyword: 'opencode_no_result_20261128', order: 'rel' as const },
  ];
  for (const query of queries) {
    try {
      const result = await client.getList(query);
      console.log(
        JSON.stringify({
          query,
          count: result.data.length,
          firstId: result.data[0]?.id,
          firstTime: result.data[0]?.time,
          meta: result.meta,
        }),
      );
    } catch (error) {
      console.error(error);
      process.exitCode = 1;
      // Do not continue probing a blocked or unavailable upstream.
      break;
    }
    await delay(3000);
  }
  if (!process.exitCode) {
    const response = await fetch('https://share.dmhy.org/topics/advanced-search', {
      signal: AbortSignal.timeout(15_000),
      redirect: 'error',
    });
    if (!response.ok || Number(response.headers.get('content-length')) > 5_242_880) {
      throw new Error('Invalid advanced-search response');
    }
    // A maintenance check, not a production transport. Bound the streamed body too.
    let bytes = 0;
    const chunks: Uint8Array[] = [];
    const reader = response.body!.getReader();
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        bytes += part.value.byteLength;
        if (bytes > 5_242_880) throw new Error('Advanced-search response too large');
        chunks.push(part.value);
      }
    } finally {
      await reader.cancel();
      reader.releaseLock();
    }
    const current = parseAdvancedSearchOptions(Buffer.concat(chunks).toString('utf8'));
    const snapshot = parseDMHYSearchOptions();
    console.log(
      JSON.stringify({
        options: Object.fromEntries(
          Object.entries(current).map(([key, values]) => [key, values.length]),
        ),
        snapshotMatches: JSON.stringify(current) === JSON.stringify(snapshot),
      }),
    );
  }
} finally {
  await client.close();
}
