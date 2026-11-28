# 1.x → 2.x

2.0.0 是破坏性重构，本地版本未自动发布。

## 保留

- 包名、`GET /api/list`、`GET /api/options` 和成功响应 `data` 字段。
- 原查询字段、三种排序值、默认端口 20226 和 `/api` 前缀。
- 主要条目字段名；`id` 仍是完整 topic slug。
- 旧 parser 导出名字（但行为更严格），简体展示意图。

## 必须迁移

| 1.x                                                 | 2.x                                              |
| --------------------------------------------------- | ------------------------------------------------ |
| CommonJS，未约束 Node                               | ESM，仅 Node 24.x                                |
| 导出已创建 `app`、`dmhyRouter`                      | `http` 子入口导出 app/router 工厂                |
| `scrapeDMHYList(query, arbitraryOptions)` 返回 HTML | `client.getList(query)` 返回解析结果和缓存元数据 |
| HTTP 中间件十分钟缓存                               | 客户端共享缓存，库调用同样保护上游               |
| 时间依赖主机 TZ 的英文字符串                        | UTC ISO 8601，上游时区偏移显式配置               |
| 任意 query 透传与二次 decode                        | 白名单、范围、重复参数及原始编码校验             |
| 缺少表格返回 `[]`                                   | 除已识别合法空结果外抛出类型化错误               |
| 标题等可能含 HTML                                   | 纯文本，实体解码                                 |
| 未知计数可能 NaN/null                               | 缺失字段省略                                     |
| 大小可能为小数 bytes                                | 取整 bytes                                       |
| 无字幕组可能为空字符串                              | 可选字段省略                                     |
| 全局开放 CORS，前端 fallback                        | 默认跨域关闭，未知路由 404                       |
| `npm start` 是 nodemon                              | `dev` 开发，`start` 运行编译产物                 |

旧 `scrapeDMHYList` 不保留任意请求覆盖或隐藏全局客户端兼容层。若业务真需要离线 HTML 解析，可直接调用 `parseDMHYList(html)`；不要绕过客户端自行实现每访客抓取。

## 示例

旧：

```ts
import { app, dmhyRouter, scrapeDMHYList, parseDMHYList } from 'dmhy-get-api-unofficial';
const list = parseDMHYList(await scrapeDMHYList({ keyword: '动画' }));
```

新：

```ts
import { createDMHYClient } from 'dmhy-get-api-unofficial';
import { createDMHYApp } from 'dmhy-get-api-unofficial/http';
const client = createDMHYClient();
const { data: list, meta } = await client.getList({ keyword: '动画' });
const app = createDMHYApp({ client });
```

Swagger UI 路径继续为 `/swagger`，OpenAPI 为 `/api/doc`，但不再依赖运行时扫描 TypeScript 注释。前端应展示 `meta.fetchedAt` 和 `meta.stale`。
