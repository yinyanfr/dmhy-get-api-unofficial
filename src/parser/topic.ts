import { load, type Cheerio, type CheerioAPI } from 'cheerio';
import type { AnyNode, Element } from 'domhandler';
import { DMHYError } from '../errors.js';
import { normalizeTopicSlug, topicURL, TOPIC_LIMITS } from '../topic.js';
import type { DMHYTopic, TopicContentNode, TopicContentTag, TopicFile } from '../types.js';
import { parseSize, parseTime, type ParserOptions } from './list.js';
import { Converter } from 'opencc-js';

const convert = Converter({ from: 'tw', to: 'cn' });
const text = (raw: string) => convert(raw.replace(/\s+/gu, ' ').trim());
const failure = () => new DMHYError('PARSE_ERROR', '上游详情结构异常或超过解析边界');
const tags: Record<string, TopicContentTag> = {
  p: 'paragraph',
  div: 'container',
  strong: 'strong',
  b: 'strong',
  em: 'emphasis',
  i: 'emphasis',
  u: 'underline',
  s: 'strike',
  del: 'strike',
  blockquote: 'blockquote',
  pre: 'pre',
  code: 'code',
  ul: 'unorderedList',
  ol: 'orderedList',
  li: 'listItem',
  h1: 'heading',
  h2: 'heading',
  h3: 'heading',
  h4: 'heading',
  h5: 'heading',
  h6: 'heading',
};

function safeLink(raw: string | undefined, base: URL): string | undefined {
  if (!raw || raw.length > 2048 || /[\p{Cc}\s]/u.test(raw)) return undefined;
  try {
    const url = new URL(raw, base);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
      return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

/** Return only a canonical magnet, never unvalidated trackers or arbitrary parameters. */
export function parseTopicMagnet(raw: string): { magnet: string; infoHash: string } | undefined {
  if (raw.length > 16_384 || !/^magnet:\?/i.test(raw) || /[#\s\p{Cc}]/u.test(raw)) return undefined;
  const params = new URLSearchParams(raw.slice(8));
  const xt = params.getAll('xt');
  if (xt.length !== 1) return undefined;
  const hash = xt[0]!.match(/^urn:btih:([a-f0-9]{40}|[a-z2-7]{32})$/i)?.[1];
  if (!hash) return undefined;
  let infoHash = hash.toLowerCase();
  if (hash.length === 32) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const bytes: number[] = [];
    let bits = 0;
    let value = 0;
    for (const char of hash.toUpperCase()) {
      value = (value << 5) | alphabet.indexOf(char);
      bits += 5;
      if (bits >= 8) {
        bits -= 8;
        bytes.push((value >>> bits) & 255);
        value &= (1 << bits) - 1;
      }
    }
    infoHash = Buffer.from(bytes).toString('hex');
  }
  return { magnet: `magnet:?xt=urn:btih:${infoHash}`, infoHash };
}

function description($: CheerioAPI, nodes: AnyNode[], base: URL): TopicContentNode[] {
  let count = 0;
  let length = 0;
  function walk(node: AnyNode, depth: number): TopicContentNode[] {
    if (++count > TOPIC_LIMITS.contentNodes || depth > TOPIC_LIMITS.contentDepth) throw failure();
    if (node.type === 'text') {
      length += node.data.length;
      if (length > TOPIC_LIMITS.contentTextLength) throw failure();
      // Preserve whitespace/line breaks in pre/code; never simplify literal code.
      return [{ type: 'text', text: node.data }];
    }
    if (node.type !== 'tag') return [];
    if (node.name === 'br') return [{ type: 'break' }];
    if (node.name === 'img') {
      const alt = $(node).attr('alt') ?? '';
      length += alt.length;
      if (length > TOPIC_LIMITS.contentTextLength) throw failure();
      return [{ type: 'image', alt, status: 'unsupported' }];
    }
    const children = node.children.flatMap((child) => walk(child, depth + 1));
    if (node.name === 'a') {
      const url = safeLink($(node).attr('href'), base);
      return url ? [{ type: 'link', url, children }] : children;
    }
    const tag = Object.hasOwn(tags, node.name) ? tags[node.name] : undefined;
    return tag ? [{ type: 'element', tag, children }] : children;
  }
  return nodes.flatMap((node) => walk(node, 0));
}

function files(
  $: CheerioAPI,
  detail: Cheerio<Element>,
): Pick<DMHYTopic, 'files' | 'filesUnavailableReason'> {
  const container = detail.find('.file_list');
  if (!container.length) return {};
  if (container.length !== 1) throw failure();
  // Absence, a recognized empty list, and an unrecognized/error panel are
  // different states. Never turn arbitrary non-list markup into files: [].
  function children(parent: Cheerio<Element>, allowed: string[]): Element[] {
    const result: Element[] = [];
    for (const node of parent.contents().toArray()) {
      if (node.type === 'comment' || (node.type === 'text' && !node.data.trim())) continue;
      if (node.type !== 'tag' || !allowed.includes(node.name)) throw failure();
      result.push(node);
    }
    return result;
  }
  const roots = children(container, ['ul', 'ol']);
  if (roots.length !== 1) throw failure();
  const rows: Element[] = [];
  function visitList(list: Element, depth: number): void {
    if (depth > TOPIC_LIMITS.fileDepth) throw failure();
    for (const row of children($(list), ['li'])) {
      if (rows.length >= TOPIC_LIMITS.files) throw failure();
      rows.push(row);
      for (const nested of $(row).children('ul, ol').toArray()) visitList(nested, depth + 1);
    }
  }
  visitList(roots[0]!, 0);
  const recognizedRows = new Set(rows);
  if (
    container
      .find('li')
      .toArray()
      .some((row) => !recognizedRows.has(row))
  )
    throw failure();
  const labels = new Map<AnyNode, string>();
  let visited = 0;
  let totalLength = 0;
  let labelLength = 0;
  function label(row: AnyNode): string {
    const cached = labels.get(row);
    if (cached !== undefined) return cached;
    function walk(node: AnyNode, depth: number): string {
      if (++visited > TOPIC_LIMITS.fileNodes || depth > TOPIC_LIMITS.fileDepth) throw failure();
      if (node.type === 'text') {
        labelLength += node.data.length;
        if (labelLength > TOPIC_LIMITS.fileTextLength) throw failure();
        return node.data;
      }
      if (
        node.type !== 'tag' ||
        ['ul', 'ol', 'img'].includes(node.name) ||
        $(node).hasClass('bt_file_size')
      )
        return '';
      return node.children.map((child) => walk(child, depth + 1)).join('');
    }
    const value = walk(row, 0)
      .replace(/\s*\r?\n\s*/g, ' ')
      .trim();
    labels.set(row, value);
    return value;
  }
  // Validate every label, including empty directories, before deciding whether
  // the list is usable. A missing name must not hide invalid markup or limits.
  let missingName = false;
  for (const row of rows) {
    const value = label(row).replace(/\/$/, '');
    if (!value) missingName = true;
    if (value.length > TOPIC_LIMITS.filePathLength || /\p{Cc}/u.test(value)) throw failure();
  }
  const parsed: TopicFile[] = rows
    .map((row) => {
      if ($(row).children('ul, ol').length) return undefined;
      // Only direct nested lists have an unambiguous directory contract.
      if ($(row).find('li').length) throw failure();
      const size = parseSize($(row).find('.bt_file_size').first().text());
      // Preserve literal names (including traditional Chinese), unlike display metadata.
      const parents = $(row).parentsUntil(container, 'li').toArray().reverse();
      if (parents.length > TOPIC_LIMITS.fileDepth) throw failure();
      const path = [...parents.map((parent) => label(parent).replace(/\/$/, '')), label(row)].join(
        '/',
      );
      totalLength += path.length;
      if (totalLength > TOPIC_LIMITS.fileTextLength) throw failure();
      if (path.length > TOPIC_LIMITS.filePathLength || /\p{Cc}/u.test(path)) throw failure();
      const name = path.split('/').at(-1)!;
      if (!name && label(row)) throw failure();
      return { path, name, size };
    })
    .filter((file) => file !== undefined);
  return missingName ? { filesUnavailableReason: 'missing-name' } : { files: parsed };
}

export function parseDMHYTopic(html: string, slug: string, options: ParserOptions = {}): DMHYTopic {
  const id = normalizeTopicSlug(slug);
  const url = topicURL(id);
  const offset = options.timezoneOffsetMinutes ?? 480;
  if (!Number.isInteger(offset) || Math.abs(offset) > 840)
    throw new TypeError('Invalid timezone offset');
  if (Buffer.byteLength(html) > TOPIC_LIMITS.htmlBytes) throw failure();
  const $ = load(html);
  const canonical = $('head > link[rel="canonical"]').attr('href');
  if (canonical) {
    const canonicalURL = safeLink(canonical, url);
    if (!canonicalURL || canonicalURL !== url.href) throw failure();
  }
  $(
    'script, style, noscript, iframe, object, embed, svg, math, template, form, input, button, video, audio, canvas, link, meta, base',
  ).remove();
  // Rich-text content may itself contain these class names. Only page-level
  // containers and their direct structural children are authoritative metadata.
  const main = $('.topic-main').filter(
    (_, node) => $(node).parents('.topic-main, .topic-nfo, .user-sidebar').length === 0,
  );
  const header = main.children('.topic-title');
  const titles = header.children('h3');
  const title = text(titles.text());
  const nfo = main.children('.topic-nfo');
  if (
    main.length !== 1 ||
    header.length !== 1 ||
    titles.length !== 1 ||
    !title ||
    nfo.length !== 1
  ) {
    const body = $('body').text();
    if (
      /captcha|cloudflare|access denied|驗證碼|验证码|訪問被拒絕|請先登[入錄]|请先登[入录]/i.test(
        body,
      )
    )
      throw new DMHYError('UPSTREAM_BLOCKED', '上游要求验证或登录');
    if (
      main.length === 0 &&
      /動漫花園資源網|动漫花园资源网/.test($('head > title').text()) &&
      $('.main > .ui-widget > .ui-state-error')
        .toArray()
        .some(
          (node) =>
            /^提示信息[:：]$/.test($(node).find('p > strong').first().text().trim()) &&
            /^您(?:訪問|访问)的(?:主題|主题)不存在[。.]\(#3\)$/.test(
              $(node).find('ul > li').first().text().trim(),
            ),
        )
    )
      throw new DMHYError('TOPIC_NOT_FOUND', '资源不存在');
    throw failure();
  }
  // Current pages have no canonical link; the validated request URL is authoritative.
  const info = header.children('.resource-info');
  const sidebar = main.siblings('.user-sidebar');
  const detail = main.children('.resource-detail');
  if (info.length > 1 || sidebar.length > 1 || detail.length > 1) throw failure();
  const category = info.find('a[href*="/topics/list/sort_id/"]').last();
  const avatars = sidebar.children('.avatar');
  const uploader = avatars.find('a[href*="/topics/list/user_id/"]').first();
  const group = avatars.find('a[href*="/topics/list/team_id/"]').first();
  const field = (pattern: RegExp) =>
    info
      .find('li')
      .toArray()
      .find((node) => pattern.test($(node).text().trim()));
  const timeNode = field(/^(?:發佈時間|发布时间)\s*[:：]/u);
  const sizeNode = field(/^文件大小\s*[:：]/u);
  const numericId = (href: string | undefined, kind: string) =>
    href?.match(new RegExp(`^/topics/list/${kind}/(\\d+)/?$`))?.[1];
  const links = detail
    .find('a[href]')
    .filter((_, node) => $(node).parentsUntil(detail, '.file_list').length === 0);
  const magnets = links
    .toArray()
    .map((node) => parseTopicMagnet($(node).attr('href')!))
    .filter((value) => !!value);
  if (new Set(magnets.map((value) => value.infoHash)).size > 1) throw failure();
  const torrentNode = links.toArray().find((node) => {
    const candidate = safeLink($(node).attr('href'), url);
    if (!candidate) return false;
    const link = new URL(candidate);
    return (
      link.hostname === 'dl.dmhy.org' &&
      !link.port &&
      !link.search &&
      !link.hash &&
      /^\/\d{4}\/\d{2}\/\d{2}\/[a-f0-9]{40}\.torrent$/i.test(link.pathname)
    );
  });
  const torrentURL = torrentNode ? new URL($(torrentNode).attr('href')!, url) : undefined;
  if (torrentURL) torrentURL.protocol = 'https:';
  if (
    torrentURL &&
    magnets[0] &&
    torrentURL.pathname.split('/').at(-1)!.slice(0, -8).toLowerCase() !== magnets[0].infoHash
  )
    throw failure();
  return {
    id,
    title,
    url: url.href,
    category: text(category.text()) || undefined,
    categoryId: numericId(category.attr('href'), 'sort_id'),
    uploader: text(uploader.text()) || undefined,
    uploaderId: numericId(uploader.attr('href'), 'user_id'),
    group: text(group.text()) || undefined,
    groupId: numericId(group.attr('href'), 'team_id'),
    time: timeNode ? parseTime($(timeNode).find('span').first().text(), offset) : undefined,
    size: sizeNode ? parseSize($(sizeNode).find('span').first().text()) : undefined,
    ...magnets[0],
    description: description($, nfo.contents().toArray(), url),
    ...files($, detail),
    torrent: torrentURL
      ? {
          url: torrentURL.href,
          access: /會員專用|会员专用/.test($(torrentNode!).closest('p').text())
            ? 'members-only'
            : 'unknown',
        }
      : undefined,
    imagePolicy: 'unsupported',
  };
}
