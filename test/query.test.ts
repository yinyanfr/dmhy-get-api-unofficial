import { expect, it } from 'vitest';
import { normalizeQuery } from '../src/index.js';
import { parseHTTPQuery } from '../src/query.js';
import type { DMHYQuery } from '../src/types.js';

it('normalizes equivalent queries without changing keyword internals', () => {
  expect(normalizeQuery({ page: '01', sort_id: '000', keyword: ' 动画  A ' })).toEqual(
    normalizeQuery({ page: 1, sort_id: 0, keyword: '动画  A' }),
  );
});
it.each([
  { page: 0 },
  { page: 1001 },
  { page: '1x' },
  { page: ['1'] },
  { page: {} },
  { order: 'bad' },
  { keyword: 1 },
  { keyword: 'x'.repeat(201) },
  { keyword: '\u0000' },
  { team_id: -1 },
  { team_id: 1.5 },
  { team_id: Number.MAX_SAFE_INTEGER + 1 },
  { unknown: '1' },
  null,
  [],
])('rejects invalid query: %j', (query) => {
  expect(() => normalizeQuery(query as DMHYQuery)).toThrow();
});
it('decodes once, preserving Chinese, percentages and encoded plus signs', () => {
  expect(parseHTTPQuery('/api/list?keyword=%E5%8A%A8%E7%94%BB+100%25%2B')).toEqual({
    keyword: '动画 100%+',
  });
  expect(parseHTTPQuery('/api/list?keyword=%2520')).toEqual({ keyword: '%20' });
  expect(parseHTTPQuery('/api/list?keyword=a?b')).toEqual({ keyword: 'a?b' });
});
it.each([
  'keyword=%',
  'keyword=%FF',
  'page=1&page=2',
  'keyword[]=x',
  'keyword[x]=1',
  'url=https://evil.test',
])('rejects raw malformed query %s', (query) => {
  expect(() => parseHTTPQuery('/api/list?' + query)).toThrow();
});
