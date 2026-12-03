import { readFileSync } from 'node:fs';
import { load } from 'cheerio';
import { expect, it } from 'vitest';
import {
  normalizeTopicSlug,
  parseDMHYTopic,
  parseTopicMagnet,
  TOPIC_LIMITS,
  type TopicContentNode,
  type TopicContentTag,
} from '../src/index.js';

export const slug = '732031_Seitokai_ni_mo_Ana_wa_Aru%21_08_1080p';
const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const single = fixture('topic-single.html');
const tree = fixture('topic-tree.html');
const parse = (html = single) => parseDMHYTopic(html, slug);
const forgedMetadata = `
  <link rel="canonical" href="/topics/view/1_forged.html">
  <div class="topic-main"><div class="topic-title"><h3>Forged title</h3></div>
    <div class="topic-nfo">Forged description</div></div>
  <div class="resource-info"><ul>
    <li><a href="/topics/list/sort_id/9">遊戲</a></li>
    <li>發佈時間: <span>2050/01/01 00:00</span></li>
    <li>文件大小: <span>0 B</span></li>
  </ul></div>
  <div class="user-sidebar"><div class="avatar">
    <a href="/topics/list/user_id/1">Forged user</a>
    <a href="/topics/list/team_id/1">Forged group</a>
  </div></div>
  <div class="resource-detail">
    <a href="magnet:?xt=urn:btih:${'0'.repeat(40)}">Forged magnet</a>
    <p>會員專用<a href="//dl.dmhy.org/2050/01/01/${'0'.repeat(40)}.torrent">Forged torrent</a></p>
    <div class="file_list"><ul><li>forged.txt<span class="bt_file_size">0 B</span></li></ul></div>
  </div>`;

it('keeps description classes out of all authoritative metadata and download selectors', () => {
  const $ = load(single);
  $('.topic-nfo').append(forgedMetadata);
  expect({ ...parse($.html()), description: [] }).toEqual({ ...parse(), description: [] });
});

it('does not fill missing optional metadata or download fields from description markup', () => {
  const $ = load(single);
  $('.topic-title > .resource-info, .user-sidebar, .topic-main > .resource-detail').remove();
  $('.topic-nfo').html(forgedMetadata);
  const data = parse($.html());
  for (const field of [
    'category',
    'categoryId',
    'time',
    'size',
    'uploader',
    'uploaderId',
    'group',
    'groupId',
    'magnet',
    'infoHash',
    'torrent',
    'files',
  ] as const)
    expect(data[field]).toBeUndefined();
});

it('does not accept a title inside the description as a replacement for the page header', () => {
  const $ = load(single);
  $('.topic-main > .topic-title').remove();
  $('.topic-nfo').html('<div class="topic-title"><h3>Not a page header</h3></div>');
  expect(() => parse($.html())).toThrow(expect.objectContaining({ code: 'PARSE_ERROR' }));
});

it('does not extract download links from displayed file names', () => {
  const $ = load(single);
  $('.file_list li').append(`<a href="magnet:?xt=urn:btih:${'0'.repeat(40)}"></a>`);
  expect(parse($.html()).infoHash).toBe(parse().infoHash);
});

const renderTags: Record<TopicContentTag, string> = {
  container: 'div',
  paragraph: 'p',
  strong: 'strong',
  emphasis: 'em',
  underline: 'u',
  strike: 's',
  blockquote: 'blockquote',
  pre: 'pre',
  code: 'code',
  unorderedList: 'ul',
  orderedList: 'ol',
  listItem: 'li',
  heading: 'h4',
};
const escapeHTML = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
function render(nodes: TopicContentNode[]): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case 'text':
          return escapeHTML(node.text);
        case 'break':
          return '<br>';
        case 'image':
          return `<span>${escapeHTML(node.alt)}</span>`;
        case 'link':
          return `<a href="${escapeHTML(node.url)}">${render(node.children)}</a>`;
        case 'element': {
          const tag = renderTags[node.tag];
          return `<${tag}>${render(node.children)}</${tag}>`;
        }
      }
    })
    .join('');
}
it.each([
  '<div><p>first</p><p>second</p></div>',
  '<div><ul><li>item</li></ul><pre>code</pre></div>',
  '<div><div><p>nested</p></div><blockquote><p>quote</p></blockquote></div>',
])('keeps valid block containers stable through SSR HTML parsing: %s', (content) => {
  const $ = load(single);
  $('.topic-nfo').html(content);
  const nodes = parse($.html()).description;
  expect(nodes[0]).toMatchObject({ type: 'element', tag: 'container' });
  const rendered = render(nodes);
  expect(rendered).toBe(content);
  expect(load(rendered)('body').html()).toBe(rendered);
});

it('parses the issue example independently, with normalized BTIH, bytes and UTC timestamps', () => {
  expect(parse()).toMatchObject({
    id: slug,
    url: `https://share.dmhy.org/topics/view/${slug}.html`,
    title: expect.stringContaining('学生会也有洞！'),
    category: '动画',
    categoryId: '2',
    uploader: 'Likory',
    uploaderId: '785664',
    groupId: '649',
    time: '2026-12-03T05:56:00.000Z',
    size: Math.round(349.4 * 1024 ** 2),
    magnet: 'magnet:?xt=urn:btih:07d385c0c62528212dd10fe3fcf3604049d6fae7',
    infoHash: '07d385c0c62528212dd10fe3fcf3604049d6fae7',
    torrent: {
      url: 'https://dl.dmhy.org/2026/12/03/07d385c0c62528212dd10fe3fcf3604049d6fae7.torrent',
      access: 'members-only',
    },
    imagePolicy: 'unsupported',
    files: [
      {
        path: '[云光字幕组] 学生会也有洞！ Seitokai ni mo Ana wa Aru! [08].mp4',
        name: '[云光字幕组] 学生会也有洞！ Seitokai ni mo Ana wa Aru! [08].mp4',
        size: Math.round(349.4 * 1024 ** 2),
      },
    ],
  });
  expect(parse(single.replaceAll('magnet:?', 'MAGNET:?')).infoHash).toBe(
    '07d385c0c62528212dd10fe3fcf3604049d6fae7',
  );
});

it('preserves description order and formatting without providing image URLs', () => {
  const data = parse();
  const serialized = JSON.stringify(data.description);
  expect(data.description[0]).toEqual({
    type: 'element',
    tag: 'paragraph',
    children: [{ type: 'image', alt: '海報', status: 'unsupported' }],
  });
  expect(serialized).toContain('"tag":"strong"');
  expect(serialized).toContain('"type":"break"');
  expect(serialized).toContain('https://example.org/recruit');
  expect(serialized).not.toContain('seeusercontent');
  expect(serialized).not.toContain('loli.net');
});

it('parses nested directories, literal names, unknown sizes and zero-byte files', () => {
  const data = parse(tree);
  expect(data.files).toEqual([
    { path: '動畫/繁體  01.mkv', name: '繁體  01.mkv', size: 1610612736 },
    { path: '動畫/字幕/第一集.ass', name: '第一集.ass', size: undefined },
    { path: 'Extras/特典.txt', name: '特典.txt', size: 0 },
  ]);
  expect(data.size).toBeUndefined();
  expect(data.group).toBeUndefined();
  expect(data.uploader).toBeUndefined();
  expect(data.categoryId).toBe('31');
  expect(JSON.stringify(data.description)).toContain('原始  代碼\\n  保留空白');
});

it('parses the historical flat-path multi-file fixture', () => {
  const data = parseDMHYTopic(
    fixture('legacy-item.html'),
    '597900_VCB-Studio_Nagi_no_Asukara_10-bit_1080p_HEVC_BDRip_Fin',
  );
  expect(data.files!.length).toBeGreaterThan(26);
  expect(data.files![0]?.path).toContain('[Ma10p_1080p]/');
  expect(data.categoryId).toBe('31');
  expect(data.time).toBe('2022-04-19T04:52:00.000Z');
  expect(data.infoHash).toBe('2351f0673c51dc9e4b1abb127dddbd1c70cf701d');
});

it('distinguishes a missing file list from an explicitly empty list', () => {
  expect(parse(single.replace('class="file_list"', 'class="unavailable"')).files).toBeUndefined();
  expect(parse(single.replace(/<li><img alt="mp4".*?<\/li>/s, '')).files).toEqual([]);
  const $ = load(single);
  $('.file_list').html('<ul>\n<!-- confirmed empty -->\n</ul>');
  expect(parse($.html()).files).toEqual([]);
});

it('preserves valid details when a recognized file row has no name, without using icon alt', () => {
  const data = parse(fixture('topic-missing-file-name.html'));
  expect(data.files).toBeUndefined();
  expect(data.filesUnavailableReason).toBe('missing-name');
  expect(data.title).toBe('有效的资源标题');
  expect(data.description).toHaveLength(1);
  expect(data.magnet).toBe(parse().magnet);
  expect(data.torrent).toEqual(parse().torrent);
  expect(JSON.stringify(data)).not.toContain('not-a-file-name');
});

it.each([
  '<li>ok.txt</li><li><span class="bt_file_size">1GB</span></li>',
  '<li></li><li><img alt="fake.txt"><span class="bt_file_size">0 B</span></li>',
  '<li>dir<ul><li></li><li>ok.txt</li></ul></li>',
  '<li><ul><li>ok.txt</li></ul></li>',
  '<li><ul></ul></li>',
])('omits the entire file list when any file or directory name is missing: %s', (rows) => {
  const $ = load(single);
  $('.file_list').html(`<ul>${rows}</ul>`);
  expect(parse($.html())).toMatchObject({ filesUnavailableReason: 'missing-name' });
  expect(parse($.html()).files).toBeUndefined();
});

it.each([
  '<li></li><p>unknown structure</p>',
  '<li></li><li><div><ul><li>ambiguous.txt</li></ul></div></li>',
  '<li></li><li>dir<ul><li>ok.txt</li></ul><div><ul><li>hidden.txt</li></ul></div></li>',
  '<li></li><li>' + 'x'.repeat(TOPIC_LIMITS.filePathLength + 1) + '</li>',
  '<li></li><li>bad\u0001name</li>',
  '<li></li><li>invalid-file/</li>',
  '<li></li>'.repeat(TOPIC_LIMITS.files + 1),
  '<li></li><li>' + '<span>'.repeat(40) + 'x' + '</span>'.repeat(40) + '</li>',
  '<li></li>' + '<li>dir<ul>'.repeat(40) + '<li>x</li>' + '</ul></li>'.repeat(40),
])('does not let a missing name hide invalid structure or budget violations', (rows) => {
  const $ = load(single);
  $('.file_list').html(`<ul>${rows}</ul>`);
  expect(() => parse($.html())).toThrow(expect.objectContaining({ code: 'PARSE_ERROR' }));
});

it('still enforces label node and text budgets after finding a missing name', () => {
  for (const rows of [
    '<li></li><li>' + '<span></span>'.repeat(TOPIC_LIMITS.fileNodes + 1) + '</li>',
    '<li></li><li>' + 'x'.repeat(TOPIC_LIMITS.fileTextLength + 1) + '</li>',
    '<li></li>' + `<li>${'x'.repeat(4000)}</li>`.repeat(300),
  ]) {
    const $ = load(single);
    $('.file_list').html(`<ul>${rows}</ul>`);
    expect(() => parse($.html())).toThrow(expect.objectContaining({ code: 'PARSE_ERROR' }));
  }
});

it('only marks missing names, not absent, empty or complete file lists', () => {
  const $ = load(single);
  expect(parse().filesUnavailableReason).toBeUndefined();
  expect(parse(tree).filesUnavailableReason).toBeUndefined();
  $('.file_list').html('<ul></ul>');
  expect(parse($.html()).filesUnavailableReason).toBeUndefined();
  $('.file_list').remove();
  expect(parse($.html()).filesUnavailableReason).toBeUndefined();
});

it.each([
  '<p>File listing temporarily unavailable</p>',
  '<table><tbody><tr><td>file.txt</td></tr></tbody></table>',
  '<ul><p>File listing temporarily unavailable</p></ul>',
  '<ul></ul><p>Error</p>',
  '',
  '<li>orphan.txt</li>',
  '<ul></ul><ul></ul>',
  '<ul>Unknown message</ul>',
])('rejects unrecognized file-list markup instead of reporting zero files: %j', (content) => {
  const $ = load(single);
  $('.file_list').html(content);
  expect(() => parse($.html())).toThrow(expect.objectContaining({ code: 'PARSE_ERROR' }));
});
it('rejects mismatched canonical identity and duplicate detail structures', () => {
  expect(() =>
    parse(
      single.replace('</head>', '<link rel="canonical" href="/topics/view/1_other.html"></head>'),
    ),
  ).toThrow();
  expect(() => parse(single.replace('</body>', '<div class="topic-main"></div></body>'))).toThrow();
  expect(() => parse(single.replace('class="topic-nfo"', 'class="changed"'))).toThrow();
});

it('recognizes the real HTTP 200 missing-topic panel only with independent site markers', () => {
  const missing = fixture('topic-not-found.html');
  expect(() => parse(missing)).toThrow(expect.objectContaining({ code: 'TOPIC_NOT_FOUND' }));
  expect(() => parse(missing.replace('動漫花園資源網', 'Unknown site'))).toThrow(
    expect.objectContaining({ code: 'PARSE_ERROR' }),
  );
  expect(() => parse(missing.replace('您訪問的主題不存在。(#3)', '未知故障'))).toThrow(
    expect.objectContaining({ code: 'PARSE_ERROR' }),
  );
});

it('never returns active HTML, attributes, unsafe links, embeds, image URLs or script contents', () => {
  const unsafe = single.replace(
    '<strong>簡介</strong>',
    `
    <script>secretScript()</script><style>.secretCSS{}</style>
    <iframe src="https://secret.test"></iframe><svg><script>svgSecret()</script></svg>
    <a href="javascript:alert(1)" onclick="secretEvent()">text</a>
    <a href="data:text/html,secretData">data</a>
    <a href="https://user:secretPassword@example.org/">credentials</a>
    <img src="file:///secret" onerror="secretEvent()" alt="safe alternative">
    <a href="/cms/page/name/faq.html">FAQ</a>`,
  );
  const result = JSON.stringify(parse(unsafe).description);
  for (const bad of [
    'secretScript',
    'secretCSS',
    'secret.test',
    'svgSecret',
    'secretEvent',
    'javascript:',
    'data:',
    'secretPassword',
    'file:',
  ])
    expect(result).not.toContain(bad);
  expect(result).toContain('safe alternative');
  expect(result).toContain('https://share.dmhy.org/cms/page/name/faq.html');
});

it('flattens unknown prototype-named containers without treating inherited properties as tags', () => {
  const data = parse(
    single.replace('<strong>簡介</strong>', '<constructor>ordinary text</constructor>'),
  );
  expect(JSON.stringify(data.description)).toContain('ordinary text');
  expect(() => structuredClone(data)).not.toThrow();
  const allowed = new Set([
    'paragraph',
    'container',
    'strong',
    'emphasis',
    'underline',
    'strike',
    'blockquote',
    'pre',
    'code',
    'unorderedList',
    'orderedList',
    'listItem',
    'heading',
  ]);
  const walk = (nodes: typeof data.description) => {
    for (const node of nodes) {
      if (node.type === 'element') expect(allowed.has(node.tag)).toBe(true);
      if ('children' in node) walk(node.children);
    }
  };
  walk(data.description);
});

it.each([
  ['<html>server error</html>', 'PARSE_ERROR'],
  ['<title>Checking</title><body>Cloudflare captcha</body>', 'UPSTREAM_BLOCKED'],
  ['<title>登入</title><body>請先登入</body>', 'UPSTREAM_BLOCKED'],
  [
    '<title>動漫花園資源網</title><div class="main"><div class="error">資源不存在</div></div>',
    'PARSE_ERROR',
  ],
  ['<div>資源不存在</div>', 'PARSE_ERROR'],
])('classifies invalid detail pages without caching empty successes', (html, code) => {
  expect(() => parse(html)).toThrow(expect.objectContaining({ code }));
});

it.each([
  ['nodes', '<br>'.repeat(TOPIC_LIMITS.contentNodes + 1)],
  ['depth', '<div>'.repeat(40) + 'text' + '</div>'.repeat(40)],
  ['text', 'x'.repeat(TOPIC_LIMITS.contentTextLength + 1)],
])('bounds description %s', (_, content) => {
  expect(() => parse(single.replace('<strong>簡介</strong>', content))).toThrow();
});

it('bounds HTML and file counts/paths, rather than silently truncating', () => {
  expect(() => parse('x'.repeat(TOPIC_LIMITS.htmlBytes + 1))).toThrow();
  expect(() =>
    parse(single.replace('[08].mp4', 'x'.repeat(TOPIC_LIMITS.filePathLength + 1))),
  ).toThrow();
  expect(() =>
    parse(
      single.replace(
        '<li><img alt="mp4"',
        '<li>extra</li>'.repeat(TOPIC_LIMITS.files) + '<li><img alt="mp4"',
      ),
    ),
  ).toThrow();
});

it.each([
  'magnet:?xt=urn:btih:bad',
  'javascript:alert(1)',
  'magnet:?xt=urn:btih:07d385c0c62528212dd10fe3fcf3604049d6fae7&xt=urn:btih:07d385c0c62528212dd10fe3fcf3604049d6fae7',
  'magnet:?xt=urn:btih:07d385c0c62528212dd10fe3fcf3604049d6fae7#fragment',
])('omits malformed magnet %s', (value) => {
  expect(parseTopicMagnet(value)).toBeUndefined();
});

it('rejects conflicting valid magnets rather than guessing the correct hash', () => {
  expect(() =>
    parse(
      single.replace(
        'href="magnet:?xt=urn:btih:07d385c0c62528212dd10fe3fcf3604049d6fae7"',
        `href="magnet:?xt=urn:btih:${'0'.repeat(40)}"`,
      ),
    ),
  ).toThrow();
});

it('rejects a torrent filename whose info hash conflicts with the valid magnet', () => {
  expect(() =>
    parse(
      single.replace(
        '07d385c0c62528212dd10fe3fcf3604049d6fae7.torrent',
        `${'0'.repeat(40)}.torrent`,
      ),
    ),
  ).toThrow();
});

it.each(['https://evil.test/', 'https://dl.dmhy.org.evil.test/', 'https://user:pass@dl.dmhy.org/'])(
  'omits unsafe torrent link %s',
  (origin) => {
    expect(parse(single.replace('//dl.dmhy.org/', origin)).torrent).toBeUndefined();
  },
);

it('normalizes raw and encoded special characters to the same full slug', () => {
  expect(normalizeTopicSlug(decodeURIComponent(slug))).toBe(slug);
  expect(normalizeTopicSlug('123_測試')).toBe('123_%E6%B8%AC%E8%A9%A6');
});

it.each([
  '',
  '123',
  'https://share.dmhy.org/topics/view/123_title.html',
  '../123_title',
  '123_../x',
  '123_a/b',
  '123_a\\b',
  '123_a?x',
  '123_a#x',
  '123_a.html',
  '123_%2521',
  '123_%2f',
  '123_%FF',
  '123_%',
  '123_%00',
  '123_ a',
  '123_a\n',
  '123_' + 'a'.repeat(TOPIC_LIMITS.slugLength),
  '0_title',
  '123_' + '測'.repeat(500),
])('rejects unsafe slug %j', (value) => {
  expect(() => normalizeTopicSlug(value)).toThrow(
    expect.objectContaining({ code: 'INVALID_QUERY' }),
  );
});

it('bounds nested directory depth and total output paths without repeatedly cloning subtrees', () => {
  const deep =
    '<li>dir<ul>'.repeat(TOPIC_LIMITS.fileDepth + 1) +
    '<li>file.txt</li>' +
    '</ul></li>'.repeat(TOPIC_LIMITS.fileDepth + 1);
  expect(() => parse(single.replace(/<li><img alt="mp4".*?<\/li>/s, deep))).toThrow();
  const paths = Array.from({ length: 300 }, () => `<li>${'x'.repeat(4000)}</li>`).join('');
  expect(() => parse(single.replace(/<li><img alt="mp4".*?<\/li>/s, paths))).toThrow();
});
