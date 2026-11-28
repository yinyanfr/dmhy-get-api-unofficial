export const header = '<thead><tr>' + '<th>Column</th>'.repeat(9) + '</tr></thead>';
export const row = `<tr>
<td><span>2022/05/25 21:51</span></td>
<td><a class="sort-2" href="/topics/list/sort_id/2"><font color="red">動畫</font></a></td>
<td class="title"><a href="/topics/view/123_example.html">測試 <span class="keyword">動畫</span> &amp; title</a></td>
<td><a class="arrow-magnet" href="magnet:?xt=urn:btih:0123456789012345678901234567890123456789"></a></td>
<td>1.5 GiB</td><td>1,234</td><td>-</td><td>7</td>
<td><a href="/topics/list/user_id/99">上傳者 &amp; A</a></td>
</tr>`;
export const html = `<html><body><table id="topic_list">${header}<tbody>${row}</tbody></table></body></html>`;
export const emptyHTML = `<table id="topic_list">${header}<tbody></tbody></table><div>沒有可顯示資源</div>`;
export function response(
  body = html,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', ...headers },
  });
}
