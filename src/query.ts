import { DMHYError } from './errors.js';
import type { DMHYQuery, NormalizedQuery } from './types.js';

export const QUERY_LIMITS = Object.freeze({ keyword: 200, page: 1000 });
const fields = ['keyword', 'sort_id', 'team_id', 'user_id', 'order', 'page'];

function invalid(): never {
  throw new DMHYError('INVALID_QUERY', '查询参数格式或范围无效');
}

function integer(value: unknown, fallback: number, min: number, max: number): number {
  if (value === undefined || value === '') return fallback;
  if (typeof value !== 'number' && typeof value !== 'string') return invalid();
  if (typeof value === 'string' && !/^\d+$/.test(value)) return invalid();
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < min || number > max) return invalid();
  return number;
}

export function normalizeQuery(query: DMHYQuery = {}): NormalizedQuery {
  if (!query || typeof query !== 'object' || Array.isArray(query)) return invalid();
  if (Object.keys(query).some((key) => !fields.includes(key))) return invalid();
  if (query.keyword !== undefined && typeof query.keyword !== 'string') return invalid();
  const keyword = (query.keyword ?? '').trim();
  if (
    [...keyword].length > QUERY_LIMITS.keyword ||
    [...keyword].some((char) => char.codePointAt(0)! < 32 || char.codePointAt(0) === 127)
  )
    return invalid();
  const order = query.order ?? 'date-desc';
  if (!['date-desc', 'date-asc', 'rel'].includes(order)) return invalid();
  return {
    keyword,
    sort_id: String(integer(query.sort_id, 0, 0, Number.MAX_SAFE_INTEGER)),
    team_id: String(integer(query.team_id, 0, 0, Number.MAX_SAFE_INTEGER)),
    user_id: String(integer(query.user_id, 0, 0, Number.MAX_SAFE_INTEGER)),
    order,
    page: integer(query.page, 1, 1, QUERY_LIMITS.page),
  };
}

/** Validate raw escapes before decoding; URLSearchParams alone is permissive. */
export function parseHTTPQuery(url: string): DMHYQuery {
  const index = url.indexOf('?');
  const raw = index < 0 ? '' : url.slice(index + 1);
  const result: Record<string, string> = {};
  try {
    for (const pair of raw.split('&')) {
      if (!pair) continue;
      const index = pair.indexOf('=');
      const parts = index < 0 ? [pair, ''] : [pair.slice(0, index), pair.slice(index + 1)];
      const key = decodeURIComponent(parts[0]!.replace(/\+/g, ' '));
      const value = decodeURIComponent(parts[1]!.replace(/\+/g, ' '));
      if (!fields.includes(key) || Object.hasOwn(result, key)) return invalid();
      result[key] = value;
    }
  } catch {
    return invalid();
  }
  normalizeQuery(result);
  return result;
}
