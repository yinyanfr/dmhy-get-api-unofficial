# npm 库与前端接入

## 安装

需要 Node 24.x、ESM。消费者精确安装 2.1.0：

```sh
npm install dmhy-get-api-unofficial@2.1.0
```

本地开发或验证未发布改动时：

```sh
# 本仓库
npm ci
npm pack
# 消费者仓库
npm install /absolute/path/dmhy-get-api-unofficial-2.1.0.tgz
```

无需相邻仓库或私有路径。`npm run verify:package` 会打包并在独立临时目录安装，验证真实产物。2.0.0 的列表和选项接口保持兼容；详情消费者须遵循 [结构化简介和图片契约](topic.md)，包括 `container → div`。安装过早期本地 2.1.0 tarball 时应重新安装正式产物。

## 创建与复用

```ts
// 服务端模块，不得打入浏览器 bundle。
import { createDMHYClient, DMHYError } from 'dmhy-get-api-unofficial';

export const dmhy = createDMHYClient();

export async function search(keyword: string, signal?: AbortSignal) {
  try {
    const result = await dmhy.getList({ keyword }, { signal });
    // UI 可据 meta.fetchedAt 展示更新时间，据 meta.stale 展示旧数据提示。
    return result;
  } catch (error) {
    if (error instanceof DMHYError) {
      console.error(error.code); // 不记录完整搜索词。
    }
    throw error;
  }
}
```

每个长驻服务进程复用一个实例，退出时 `await dmhy.close()`。开发热重载可在宿主服务端保留实例，但不要将生产实例改成库内隐藏全局变量。宿主请求取消时传入 signal。不要在每次搜索后关闭实例。

## 导出与方法

根入口：

- `createDMHYClient(options?)`、`CLIENT_DEFAULTS`。
- `DMHYError` 及错误码、查询/条目/响应/选项类型。
- `normalizeQuery`、`QUERY_LIMITS`。
- `parseDMHYList(html, { timezoneOffsetMinutes? })`。
- `parseDMHYTopic(html, slug, { timezoneOffsetMinutes? })`、`parseTopicMagnet`。
- `normalizeTopicSlug`、`TOPIC_LIMITS`，以及 `DMHYTopic`、`TopicResult`、`TopicFile`、`TopicContentNode`、`TopicContentTag`。
- `parseDMHYSearchOptions()`：旧名字，实质是静态快照副本。
- `parseAdvancedSearchOptions(html)`：人工维护辅助。
- `parseSize`、`parseTime`。

客户端：

```ts
getList(query?: DMHYQuery, options?: { signal?: AbortSignal }): Promise<ListResult>
getTopic(slug: string, options?: { signal?: AbortSignal }): Promise<TopicResult>
getOptions(): Promise<OptionsResult>
close(): Promise<void>
```

HTTP 子入口导出 `createDMHYApp({ client, ...options })`、`createDMHYRouter(client)`、`readServerConfig()`。app 包含限流、CORS、健康、文档、错误映射；**裸 router 不包含这些策略**，嵌入其他 app 时由宿主添加。

详情字段、安全渲染、slug 编码和不支持图片获取的契约见 [topic.md](topic.md)。必须复用同一客户端查询列表和详情，才能共享限速与缓存总预算。

## 客户端配置

| 字段                  |   默认值 |
| --------------------- | -------: |
| freshTtlMs            |   600000 |
| maxAgeMs              |  3600000 |
| maxCacheEntries       |      500 |
| maxCacheBytes         | 33554432 |
| concurrency           |        1 |
| minIntervalMs         |     2000 |
| maxQueue              |       20 |
| maxWaitersPerKey      |      100 |
| timeoutMs             |    15000 |
| totalTimeoutMs        |    30000 |
| maxResponseBytes      |  5242880 |
| backoffBaseMs         |     5000 |
| backoffMaxMs          |   300000 |
| timezoneOffsetMinutes |      480 |

所有数值为整数；除间隔和队列可为 0、时区可为负外，必须为正。`maxAgeMs >= freshTtlMs`、`backoffMaxMs >= backoffBaseMs`。提高并发或缩短间隔前需评估上游负担。

毫秒配置不得超过 Node 单个计时器的安全上限 2147483647。

可注入 `fetch`、`now: () => number` 和 `onEvent`。`now` 返回 epoch 毫秒，测试时应与假计时器同步推进。事件只包含缓存状态、上游成功/错误码和耗时，不包含查询词。事件回调抛错不改变请求结果。

查询、返回结构及错误码见 [api.md](api.md)。库直接调用抛 `DMHYError`，没有 HTTP 状态。

## 部署限制

这是 Node 服务端库，不承诺浏览器、Edge Runtime 或多实例协调。Serverless 多实例会分别抓取并分别缓存；公开站点优先使用稳定单进程 Node 实例，或另行规划共享调度。
