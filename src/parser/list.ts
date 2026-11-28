import { load } from 'cheerio';
import { Converter } from 'opencc-js';
import { DMHYError } from '../errors.js';
import type { DMHYItem } from '../types.js';

const convert = Converter({ from: 'tw', to: 'cn' });
const clean = (value: string): string => convert(value.replace(/\s+/gu, ' ').trim());
const idFrom = (href?: string): string | undefined => href?.match(/\/(\d+)\/?(?:\?.*)?$/)?.[1];
const colorPattern = /^(?:[a-z]{1,20}|#[0-9a-f]{3}|#[0-9a-f]{6})$/i;

export interface ParserOptions {
  /** Explicit UTC+8 default assumption, independent of host timezone. */
  timezoneOffsetMinutes?: number;
}

export function parseSize(raw: string): number | undefined {
  const match = raw.trim().match(/^(\d+(?:\.\d+)?)\s*(B|[KMGT]i?B)$/i);
  if (!match) return undefined;
  const power = ['B', 'KB', 'MB', 'GB', 'TB'].indexOf(match[2]!.toUpperCase().replace('I', ''));
  const value = Math.round(Number(match[1]) * 1024 ** power);
  return Number.isSafeInteger(value) ? value : undefined;
}

function count(raw: string): number | undefined {
  const text = raw.trim().replace(/,/g, '');
  if (!/^\d+$/.test(text)) return undefined;
  const number = Number(text);
  return Number.isSafeInteger(number) ? number : undefined;
}

export function parseTime(raw: string, offset = 480): string | undefined {
  if (!Number.isInteger(offset) || Math.abs(offset) > 840)
    throw new TypeError('Invalid timezone offset');
  const match = raw.trim().match(/^(\d{4})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2})$/);
  if (!match) return undefined;
  const [year, month, day, hour, minute] = match.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ];
  const local = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (
    local.getUTCFullYear() !== year ||
    local.getUTCMonth() !== month - 1 ||
    local.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59
  )
    return undefined;
  return new Date(local.getTime() - offset * 60_000).toISOString();
}

export function parseDMHYList(html: string, options: ParserOptions = {}): DMHYItem[] {
  const offset = options.timezoneOffsetMinutes ?? 480;
  if (!Number.isInteger(offset) || Math.abs(offset) > 840)
    throw new TypeError('Invalid timezone offset');
  const $ = load(html);
  $('script, style, noscript, iframe').remove();
  const table = $('table#topic_list');
  if (table.length !== 1) {
    if (/captcha|cloudflare|access denied|驗證碼|验证码|訪問被拒絕/i.test($('body').text())) {
      throw new DMHYError('UPSTREAM_BLOCKED', '上游要求验证或拒绝访问');
    }
    // Live 2026 empty results omit the table entirely. Require independent site
    // and search-page markers, not just a phrase anywhere in an arbitrary page.
    const emptyMarker = $('div.clear > div')
      .toArray()
      .some((node) => /^(沒有可顯示資源|没有可显示资源)$/.test($(node).text().trim()));
    if (
      !table.length &&
      emptyMarker &&
      /動漫花園資源網|动漫花园资源网/.test($('title').text()) &&
      $('form[action="/topics/list"] input[name="keyword"]').length === 1
    )
      return [];
    throw new DMHYError('PARSE_ERROR', '上游页面缺少列表结构');
  }
  if (table.find('thead th').length < 9) throw new DMHYError('PARSE_ERROR', '上游列表表头已变化');
  const rows = table.find('tbody tr');
  if (!rows.length) {
    if (/沒有可顯示資源|没有可显示资源/.test($('body').text())) return [];
    throw new DMHYError('PARSE_ERROR', '无法确认空列表');
  }
  const result: DMHYItem[] = [];
  rows.each((_, row) => {
    const cells = $(row).children('td');
    const titleNode = cells.eq(2).find('a[href*="/topics/view/"]').first();
    const id = titleNode.attr('href')?.match(/\/topics\/view\/([^/?#]+)\.html(?:\?.*)?$/)?.[1];
    const title = clean(titleNode.text());
    if (cells.length !== 9 || !id || !title)
      throw new DMHYError('PARSE_ERROR', '上游条目缺少必要字段');
    const group = cells.eq(2).find('span.tag a').first();
    const category = cells.eq(1).find('a[class^="sort-"]').first();
    const uploader = cells.eq(8).find('a').first();
    const magnet = cells.eq(3).find('a.arrow-magnet').attr('href');
    const color = category.find('font').attr('color');
    result.push({
      id,
      title,
      group: clean(group.text()) || undefined,
      groupId: idFrom(group.attr('href')),
      category: clean(category.text()) || undefined,
      categoryId: idFrom(category.attr('href')),
      color: color && colorPattern.test(color) ? color : undefined,
      time: parseTime(cells.eq(0).find('span').first().text(), offset),
      magnet:
        magnet && /^magnet:\?[^#]*\bxt=urn:btih:(?:[a-f0-9]{40}|[a-z2-7]{32})(?:&|$)/i.test(magnet)
          ? magnet
          : undefined,
      size: parseSize(cells.eq(4).text()),
      seeder: count(cells.eq(5).text()),
      leecher: count(cells.eq(6).text()),
      completed: count(cells.eq(7).text()),
      uploader: clean(uploader.text()) || undefined,
      uploaderId: idFrom(uploader.attr('href')),
    });
  });
  return result;
}
