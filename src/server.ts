#!/usr/bin/env node
import { createDMHYClient } from './index.js';
import { createDMHYApp, readServerConfig } from './http/index.js';

const config = readServerConfig();
const client = createDMHYClient({
  ...config.client,
  onEvent: (event) => console.log(JSON.stringify(event)),
});
const app = createDMHYApp({
  ...config,
  client,
  logger: (event) => console.log(JSON.stringify(event)),
});
const server = app.listen(config.port, config.host, () => {
  console.log(JSON.stringify({ event: 'listening', host: config.host, port: config.port }));
});
server.requestTimeout = 35_000;
server.headersTimeout = 10_000;
server.keepAliveTimeout = 5000;
server.on('error', (error: NodeJS.ErrnoException) => {
  console.error(JSON.stringify({ event: 'server_error', code: error.code ?? 'UNKNOWN' }));
  void client.close().finally(() => {
    process.exitCode = 1;
  });
});

let stopping = false;
function shutdown(): void {
  if (stopping) return;
  stopping = true;
  const forced = setTimeout(() => {
    void client.close();
    server.closeAllConnections();
    process.exitCode = 1;
  }, 10_000);
  server.close(() => {
    void client.close().finally(() => clearTimeout(forced));
  });
  server.closeIdleConnections();
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
