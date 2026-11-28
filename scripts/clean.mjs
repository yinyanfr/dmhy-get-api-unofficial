import { rm } from 'node:fs/promises';

// Only this project's generated output, never caller-supplied paths.
await rm(new URL('../dist/', import.meta.url), { recursive: true, force: true });
