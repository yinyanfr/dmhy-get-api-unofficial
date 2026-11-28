import { load } from 'cheerio';
import { Converter } from 'opencc-js';
import snapshot from '../data/options.json' with { type: 'json' };
import type { SearchOption, SearchOptions } from '../types.js';
import { DMHYError } from '../errors.js';

export function parseDMHYSearchOptions(): SearchOptions {
  return structuredClone(snapshot);
}

/** Explicit maintenance helper, never automatically called by the client. */
export function parseAdvancedSearchOptions(html: string): SearchOptions {
  const $ = load(html);
  const convert = Converter({ from: 'tw', to: 'cn' });
  const select = (name: string): SearchOption[] =>
    $(`select[name="${name}"] option`)
      .toArray()
      .map((node) => {
        const color = $(node)
          .attr('style')
          ?.match(/^\s*color:\s*([#a-z0-9]+)\s*;?\s*$/i)?.[1];
        return {
          value: $(node).attr('value') ?? '',
          label: convert($(node).text().trim()),
          ...(color ? { color } : {}),
        };
      });
  const result = {
    categories: select('sort_id'),
    groups: select('team_id'),
    orders: select('order'),
  };
  if (Object.values(result).some((values) => !values.length)) {
    throw new DMHYError('PARSE_ERROR', '上游搜索选项结构无效');
  }
  return result;
}
