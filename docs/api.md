# HTTP API

默认地址 `http://127.0.0.1:20226`，成功响应保留 `{ data: ... }`。OpenAPI 位于 [openapi.json](openapi.json)，服务运行时为 `/api/doc`，UI 为 `/swagger`。

## `GET /api/list`

| 参数    | 语义   | 约束                                             |
| ------- | ------ | ------------------------------------------------ |
| keyword | 关键词 | 字符串；trim 后最多 200 Unicode 码点；无控制字符 |
| sort_id | 分类   | 非负安全整数，默认 0                             |
| team_id | 字幕组 | 同上                                             |
| user_id | 上传者 | 同上                                             |
| order   | 排序   | `date-desc` 默认，或 `date-asc`、`rel`           |
| page    | 页码   | 1–1000，默认 1                                   |

200 字符及 1000 页是本服务保护边界，不是上游官方保证。静态选项不限制可查询的 ID。

拒绝未知字段、重复字段、数组/对象参数、非法百分号编码。编码只解一次；`%25` 是百分号，`%2B` 是加号，原始 `+` 是空格。数字字段空字符串按默认值；`order=` 不合法。

```json
{
  "data": [
    {
      "id": "123_example",
      "title": "示例动画",
      "time": "2026-11-28T06:00:00.000Z",
      "size": 1610612736,
      "category": "动画",
      "categoryId": "2"
    }
  ],
  "meta": {
    "fetchedAt": "2026-11-28T06:01:00.000Z",
    "expiresAt": "2026-11-28T06:11:00.000Z",
    "staleUntil": "2026-11-28T07:01:00.000Z",
    "cache": "miss",
    "stale": false
  }
}
```

条目必有 `id`（完整 slug）和纯文本 `title`。可选：

- `group/groupId`、`category/categoryId`、`uploader/uploaderId`。
- `time`：UTC ISO 8601，上游原始时间默认按 UTC+8 解释。
- `size`：整数 bytes，按 1024 换算。
- `seeder/leecher/completed`：非负整数，未知值省略，而不是 0 或 null。
- `magnet`：经过基本协议和 BTIH 校验的磁力。
- `color`：受约束的颜色字符串。

所有 ID 是字符串。缺失可选值在 JSON 中省略；合法零结果为 `data: []`。前端仍应使用文本渲染，不能把上游来源文本交给 `innerHTML`。

`meta.cache`：`miss` 本次抓取，`hit` 新鲜缓存，`coalesced` 加入已有同键查询，`stale` 刷新失败返回旧数据。旧数据不会续期。

## `GET /api/topic/:slug`

独立详情接口，成功响应为 `{ data: DMHYTopic, meta: ListMeta }`；不依赖此前访问列表。slug 使用完整标识（支持 `!` 或一次编码后的 `%21`），不带 `.html`，不接受查询参数或双重编码。

返回纯文本基础字段、固定来源原站地址、受限结构化简介、文件路径及 bytes、校验过的磁力和 BTIH、可选的种子地址及会员限制标识。图片仅返回占位，不提供第三方 URL 或图片代理；消费者不得直接插入上游 HTML。完整字段及渲染契约见 [topic.md](topic.md) 和 OpenAPI。

`TOPIC_NOT_FOUND` 返回 404，不缓存不存在结果或将旧详情伪装成成功。未知/拦截页面、大小/解析预算超限返回相应错误，不返回空详情。列表与详情共享缓存总预算、调度及冷却。

简介中的同名 CSS 类不会被用作正式元数据。块容器为 `container`（渲染为 `div`），与 `paragraph`（`p`）分开；正式文件列表存在但结构无法识别时返回 `PARSE_ERROR` / 502，不返回 `files: []`。

## `GET /api/options`

```json
{
  "data": {
    "categories": [{ "value": "0", "label": "全部" }],
    "groups": [{ "value": "0", "label": "全部" }],
    "orders": [{ "value": "date-desc", "label": "发布时间从后往前" }]
  },
  "meta": { "source": "static", "snapshot": "legacy-2022" }
}
```

示例省略了大部分数据。实际返回仓库静态快照，字幕组已知并非最新；调用不会抓取上游。

## 错误

```json
{
  "error": { "code": "UPSTREAM_TIMEOUT", "message": "上游请求超时" },
  "requestId": "..."
}
```

| 状态 | code                                                                              |
| ---- | --------------------------------------------------------------------------------- |
| 400  | INVALID_QUERY                                                                     |
| 404  | NOT_FOUND（接口不存在）、TOPIC_NOT_FOUND（资源不存在）                            |
| 405  | METHOD_NOT_ALLOWED                                                                |
| 429  | RATE_LIMITED                                                                      |
| 499  | ABORTED（通常调用方已断开）                                                       |
| 500  | INTERNAL_ERROR                                                                    |
| 502  | NETWORK_ERROR、UPSTREAM_STATUS、UPSTREAM_BLOCKED、PARSE_ERROR、RESPONSE_TOO_LARGE |
| 503  | OVERLOADED、COOLDOWN、CLOSED                                                      |
| 504  | UPSTREAM_TIMEOUT                                                                  |

限流、过载和冷却可返回 `Retry-After` 秒数；上游状态异常如带等待信息也会透传为安全的秒数提示。公开响应不包含堆栈或上游页面。

## 其他行为

- `GET /healthz` 返回 `{"status":"ok"}`，不访问上游，不受 `/api` 访客限流。
- `/api/list`、`/api/options`、`/api/topic/:slug` 支持 GET/HEAD，其他方法返回 405（CORS 预检除外）。
- 未知路由返回 JSON 404，不提供前端静态文件或 SPA fallback。
- 每次响应带 `X-Request-Id`，默认 `Cache-Control: no-store`；客户端内部缓存不等于 CDN 缓存。
- 默认 60 次/分钟/IP，即使命中缓存也计数。可信代理及 CORS 必须显式配置。
