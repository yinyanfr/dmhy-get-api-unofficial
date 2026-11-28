import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  parseDMHYList,
  parseSize,
  parseTime,
  parseDMHYSearchOptions,
  parseAdvancedSearchOptions,
} from '../src/index.js';
import { html, emptyHTML, header, row } from './helpers.js';

describe('pure parser', () => {
  it('parses all 80 historical rows with meaningful fields', () => {
    const data = parseDMHYList(
      readFileSync(new URL('./fixtures/legacy-list.html', import.meta.url), 'utf8'),
    );
    expect(data).toHaveLength(80);
    expect(data[0]).toMatchObject({
      id: '601202_LoliHouse_Kaginado_-_19_WebRip_1080p_HEVC-10bit_AAC',
      title: '[LoliHouse] 键等 / Kaginado - 19 [WebRip 1080p HEVC-10bit AAC][简繁内封字幕]',
      group: 'LoliHouse',
      groupId: '657',
      category: '动画',
      categoryId: '2',
      uploader: 'LoliHouse',
      uploaderId: '689653',
      time: '2022-05-25T13:51:00.000Z',
      size: 135685734,
    });
    expect(data[0]?.magnet).toMatch(/^magnet:\?xt=urn:btih:YAG5FO3D/);
    expect(data[0]?.seeder).toBeUndefined();
    expect(JSON.stringify(data)).not.toContain('NaN');
  });
  it('cleans highlights/entities, handles no group and missing counters', () => {
    expect(parseDMHYList(html)[0]).toMatchObject({
      title: '测试 动画 & title',
      uploader: '上传者 & A',
      size: 1610612736,
      seeder: 1234,
      completed: 7,
    });
    expect(parseDMHYList(html)[0]?.group).toBeUndefined();
    expect(parseDMHYList(html)[0]?.leecher).toBeUndefined();
  });
  it('never executes or leaks embedded script/style markup', () => {
    const malicious = html.replace(
      '測試 ',
      '測試 <script>globalThis.hacked=true</script><img src="https://invalid.local/a" onerror="alert(1)">',
    );
    const data = parseDMHYList(malicious);
    expect(data[0]?.title).toBe('测试 动画 & title');
    expect(data[0]?.title).not.toContain('<');
  });
  it('requires positively identified empty results', () => {
    expect(parseDMHYList(emptyHTML)).toEqual([]);
    expect(
      parseDMHYList(
        '<title>搜索結果 - 動漫花園資源網</title><form action="/topics/list"><input name="keyword"></form><div class="clear"><div>沒有可顯示資源</div></div>',
      ),
    ).toEqual([]);
    expect(() => parseDMHYList('<div class="clear"><div>沒有可顯示資源</div></div>')).toThrow();
    expect(() =>
      parseDMHYList(`<table id="topic_list">${header}<tbody></tbody></table>`),
    ).toThrow();
    expect(() => parseDMHYList('<html>error</html>')).toThrow();
    expect(() => parseDMHYList('<html>Cloudflare captcha</html>')).toThrow(/验证/);
    expect(() =>
      parseDMHYList(
        html.replace('<thead>', '<thead hidden>').replace(row, '<tr><td>error</td></tr>'),
      ),
    ).toThrow();
    expect(() => parseDMHYList(html.replace(header, ''))).toThrow(/表头/);
  });
  it('omits unsafe optional fields', () => {
    const data = parseDMHYList(
      html
        .replace(
          'magnet:?xt=urn:btih:0123456789012345678901234567890123456789',
          'javascript:alert(1)',
        )
        .replace('color="red"', 'color="url(evil)"'),
    );
    expect(data[0]?.magnet).toBeUndefined();
    expect(data[0]?.color).toBeUndefined();
  });
  it('parses sizes/times explicitly, rejecting invalid data', () => {
    expect(parseSize('129.4MB')).toBe(135685734);
    expect(parseSize('3 XB')).toBeUndefined();
    expect(parseTime('2022/02/30 12:00')).toBeUndefined();
    expect(parseTime('2022/05/25 21:51', 0)).toBe('2022-05-25T21:51:00.000Z');
    expect(() => parseDMHYList(html, { timezoneOffsetMinutes: 10000 })).toThrow();
  });
  it('returns independent snapshots and can parse explicit maintenance input', () => {
    const a = parseDMHYSearchOptions();
    a.categories.length = 0;
    expect(parseDMHYSearchOptions().categories.length).toBeGreaterThan(0);
    expect(
      parseAdvancedSearchOptions(
        '<select name="sort_id"><option value="2">動畫</option></select><select name="team_id"><option value="1">組</option></select><select name="order"><option value="rel">相關</option></select>',
      ).categories[0]?.label,
    ).toBe('动画');
    expect(() => parseAdvancedSearchOptions('bad')).toThrow();
  });
});
