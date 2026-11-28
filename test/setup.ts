import { beforeEach, afterEach, vi } from 'vitest';

beforeEach(() => {
  // Tests must inject a transport; an accidental real fetch is a test failure.
  vi.stubGlobal(
    'fetch',
    vi.fn(() => {
      throw new Error('Real upstream is forbidden in offline tests');
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
