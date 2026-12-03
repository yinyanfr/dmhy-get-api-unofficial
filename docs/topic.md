# 单个资源详情

此功能解决 [Issue #1](https://github.com/yinyanfr/dmhy-get-api-unofficial/issues/1)。消费者不用抓取原站、遍历列表或引用库的私有路径。

## 服务端调用

```ts
import { createDMHYClient, DMHYError } from 'dmhy-get-api-unofficial';

// 与 getList 共用这一个长驻实例，不要给详情另建实例。
const dmhy = createDMHYClient();
try {
  const result = await dmhy.getTopic('732031_Seitokai_ni_mo_Ana_wa_Aru%21_08_1080p', {
    signal: new AbortController().signal,
  });
  console.log(result.meta.cache, result.meta.stale);
  // result.data: DMHYTopic；result.meta: 与 ListResult 相同的 ListMeta。
  if (result.data.filesUnavailableReason === 'missing-name') {
    // 展示“文件信息不完整”，继续渲染标题、简介和下载区。
    // 不根据标题或图标猜测文件名，也不要显示“零文件”。
  }
} catch (error) {
  if (error instanceof DMHYError && error.code === 'TOPIC_NOT_FOUND') {
    // 宿主详情路由返回 404；不再回退到遍历列表。
  } else {
    throw error;
  }
}
// 宿主退出时 await dmhy.close()，不是每次请求后关闭。
```

独立 HTTP 服务：`GET /api/topic/:slug`，成功为 `{ data: DMHYTopic, meta: ListMeta }`。支持 HEAD，其他方法返回 405。该接口不接受查询参数；非法编码返回 400。

宿主可实现 `/topic/:slug` 独立页面，使同标签导航、直接访问、刷新和系统后退正常工作；页面路由和导航属于消费者，本库不提供 Modal/Drawer 或前端页面。

## slug 与 URL

- 传入完整 slug，不只是数字 ID；不带 `.html`、路径、URL、查询串或 fragment。
- 支持未编码输入（包含 `!`）或恰好一次百分号编码；两者规范化为相同缓存键和 `data.id`。输出为规范化、百分号编码的完整 slug，保留大小写，不做繁简转换。
- 解码后最多 512 个 UTF-16 code units，输入最多 2048 字符；数字前缀为 1–20 位正整数，后缀允许 Unicode 字母/组合字符/数字及 `_!().,'~+-[]`。拒绝控制字符、空白、双重编码、分隔符和 `..`。
- 库调用直接传入列表的 `item.id`；不要再次编码已带 `%21` 等转义的 ID。生成 HTTP 路径可以用 `normalizeTopicSlug(item.id)`。
- 只构造 `https://share.dmhy.org/topics/view/<slug>.html`。详情重定向仅允许同源同路径且无查询串/fragment；不跟随登录页、其他资源、外站或自定义 URL。

## 字段

详情 `DMHYTopic` 沿用 `DMHYItem` 的基础字段，并新增：

| 字段                      | 语义                                                   |
| ------------------------- | ------------------------------------------------------ |
| `id`、`title`             | 必有的完整 slug 和纯文本标题                           |
| `url`                     | 固定来源的规范原站详情地址                             |
| `description`             | 有序的安全结构化节点，可为空数组                       |
| `files?`                  | 有文件列表时的数组；没有列表时缺失，明确空列表为 `[]`  |
| `filesUnavailableReason?` | `"missing-name"`：文件或目录名称缺失，省略整个 `files` |
| `infoHash?`               | 校验后 BTIH，40 位小写十六进制                         |
| `torrent?`                | 安全提取的原站链接及其访问标识                         |
| `imagePolicy`             | 固定为 `"unsupported"`                                 |

分类取页面最具体的最后一级；分类、发布人、发布组和其 ID 均可缺失。不推断做种/下载/完成计数。`time` 沿用默认 UTC+8 假设并返回 UTC ISO；`size` 为整数 bytes。上游显示大小通常已四舍五入，换算不代表种子元数据的精确原始长度。

元数据只读取详情主容器的正式头部、同级发布人侧栏和正式下载区；简介里即使出现同名 CSS 类、伪造标题、侧栏、分类、磁力或文件列表，也不能覆盖或补填元数据。文件名中的链接也不会当作下载链接。

`files` 每项为 `{ path, name, size? }`。嵌套目录转换为斜杠分隔路径，平面列表的路径直接保留；原始名称不繁转简，不解码成 URL。HTML 排版产生的换行及缩进转换为空格。路径仅用于展示，**不得拼接到本地文件系统、用于下载或自动执行**。大小无法解析时省略，只有已知零字节才为 `0`。

没有正式文件列表容器时省略 `files`，也不返回 `filesUnavailableReason`；容器中必须有一个可识别的直接 `ul`/`ol`，列表由 `li` 组成，空列表可含空白或注释。仅这种明确空列表（或仅有名称完整的空目录）才返回 `[]`。

2.1.1 修复（Issue #2）：可识别列表中任一文件或目录名称缺失（包括只有图标、大小及排版空白的条目）时，省略**整个** `files`，同时返回 `filesUnavailableReason: "missing-name"`。不返回部分列表、不从标题/图标 alt 或 title 猜测名称，也不单独暴露无法归属路径的大小。其余有效详情仍正常返回，并沿用共享缓存及元信息。这是兼容性可选字段；2.1.0 不支持此行为。

缺名不会短路结构及预算检查：提示文字、表格、孤立条目、缺少根列表、混入未知列表结构、非法路径或超限仍返回 `PARSE_ERROR`，不缓存为成功，也不触发陈旧数据降级。

`magnet` 只保留校验过的 `xt=urn:btih:<hex>`，不会透传 trackers、未知参数或执行 tracker 请求。支持 40 位 hex 和 32 位 Base32；有效磁力互相冲突时判为解析失败。无效磁力省略，不从广告、推广或脚本中提取替代值。

`torrent.url` 只允许 `dl.dmhy.org` 的日期路径和 40 位 hash `.torrent` 文件，统一为 HTTPS。`access` 为 `"members-only"`（上游明确标记会员专用）或 `"unknown"`。只是返回页面公开的链接，**不表示已验证可访问、不代理下载、不携带会员凭据、不绕过限制**。

## 简介的安全渲染契约

`TopicContentNode` 为以下联合类型：

```ts
{ type: 'text'; text: string }
{ type: 'break' }
{ type: 'element'; tag: TopicContentTag; children: TopicContentNode[] }
{ type: 'link'; url: string; children: TopicContentNode[] }
{ type: 'image'; alt: string; status: 'unsupported' }
```

`TopicContentTag` 只允许 `paragraph`、`container`、`strong`、`emphasis`、`underline`、`strike`、`blockquote`、`pre`、`code`、`unorderedList`、`orderedList`、`listItem`、`heading`。`p` 转为 `paragraph`，`div` 转为 `container`，保留合法块级嵌套，不把包含段落/列表的容器改成段落。未知容器展开其安全子节点；脚本、样式、iframe、SVG、MathML、表单和其他主动嵌入内容整体移除。任何原始标签、事件属性、CSS、`srcset`、data URL 都不返回。简介文字、代码及图片替代文本保留原语言；必须按纯文本渲染，不可交给 `innerHTML`。

消费者用固定映射将 `tag` 转为框架组件，例如 `paragraph → p`、`container → div`、`strong → strong`、`heading → h4`，不能将任意上游字符串作为标签名。图片占位建议用可放入段落的 `span` 等行内组件，避免生成无效的 HTML 嵌套。`link` 仅为无凭据的 HTTP/HTTPS URL；不要自动预取、代理或执行链接，外链应禁用框架预取并按宿主策略处理 `noopener/noreferrer`。

### 图片

**2.1.0 不提供图片获取或代理。** `image` 仅保留原位置、替代文本及 unsupported 状态，连第三方原始图片 URL 也不会返回。消费者只能渲染占位组件，不得根据描述另建代理或让浏览器自行访问图床。这样所有自动上游数据请求仍由库承担，而不是隐式转交浏览器。

未来若加入图片获取，必须另行设计已知资源标识、DNS/重定向与 SSRF 防护、MIME/解码限制、缓存和总预算；当前不存在任意 URL 代理入口。

## 错误、缓存及边界

列表与详情共用上游调度、请求间隔、队列、失败状态及 LRU/字节总预算，缓存键使用不同命名空间；并发、同键合并、取消订阅、关闭和有限陈旧降级均沿用现有行为。

- 上游 404/410，或带站点标识且精确匹配的不存在提示：`TOPIC_NOT_FOUND` → HTTP 404。不缓存不存在结果；明确删除时移除旧成功缓存，不返回旧详情、不触发全局故障冷却。
- 401/403、登录跳转、明确验证页面：`UPSTREAM_BLOCKED` → HTTP 502。
- 未知页面、必要结构缺失、矛盾的有效磁力或解析预算超限：`PARSE_ERROR` → HTTP 502。
- 网络、超时、429、5xx：沿用既有错误及有限陈旧降级；其他错误不降级。

纯解析器 `parseDMHYTopic(html, slug, options?)` 同样不联网。固定边界通过 `TOPIC_LIMITS` 公开：HTML 5 MiB、简介 5000 个输入节点、深度 32、文本 200000 code units、10000 个文件列表项（含目录）、每路径 4096 code units、文件标签遍历 100000 个节点、目录/标签深度 32、文件输出路径总长 1000000 code units。目录标签只提取一次，不反复复制整棵目录树。超限拒绝，不静默截断或伪造空结果。传输仍受客户端 `maxResponseBytes` 等配置约束；提高传输限制不会提高详情解析上限。

首版不包含评论读取/写入、头像、发布组 Logo、热门资源、云播放、推广和资源本体下载。
