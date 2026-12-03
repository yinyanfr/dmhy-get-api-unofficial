# dmhy-get-api-unofficial

动漫花园非官方爬虫：**可嵌入的 Node npm 库 + 独立 HTTP API**。两个入口使用同一套缓存、限速和解析逻辑。

要求 Node **24.x**，npm，ESM。**2.1.1** 修复详情文件列表缺名导致整页失败的问题；2.1.0 新增的独立详情能力及 2.0.0 列表与选项接口保持兼容。版本说明见 [CHANGELOG](CHANGELOG.md)，发布产物见 [GitHub Releases](https://github.com/yinyanfr/dmhy-get-api-unofficial/releases)。

## 开发与运行

```sh
npm ci
npm run typecheck
npm run lint
npm test
npm run build
npm start
```

默认监听 `127.0.0.1:20226`：

- `GET /api/list?keyword=动画`
- `GET /api/topic/:slug`
- `GET /api/options`
- `GET /healthz`
- OpenAPI：`/api/doc`，Swagger UI：`/swagger`

开发运行：`npm run dev`。默认测试完全离线；真实上游检查必须显式运行 `npm run check:upstream`。

## 作为库使用

```sh
npm install dmhy-get-api-unofficial@2.1.1
```

本地验证也可先 `npm pack`，再在消费者项目中 `npm install /absolute/path/dmhy-get-api-unofficial-2.1.1.tgz`。缺名时 `files` 省略并返回 `filesUnavailableReason: "missing-name"`，不要显示为零文件；简介渲染须支持 `container → div`，图片仍只显示占位，详见 [详情契约](docs/topic.md)。

```ts
import { createDMHYClient } from 'dmhy-get-api-unofficial';

// 仅在 Node 服务端，每个长驻进程复用一个实例，不要每次请求创建。
const client = createDMHYClient();
const { data, meta } = await client.getList({ keyword: '动画', page: 1 });
console.log(data, meta.fetchedAt, meta.stale);
// 不依赖此前访问列表；列表和详情共用同一个实例。
const topic = await client.getTopic('732031_Seitokai_ni_mo_Ana_wa_Aru!_08_1080p');
console.log(topic.data.title, topic.data.files);

// 宿主退出时调用，而不是每次请求后调用。
await client.close();
```

HTTP 工厂独立入口：

```ts
import { createDMHYApp } from 'dmhy-get-api-unofficial/http';
const app = createDMHYApp({ client });
```

默认成功缓存 10 分钟；最多 500 条、估算 32 MiB 数据；上游并发 1、请求间隔至少 2 秒。仅特定网络/状态错误允许返回自成功抓取起未满 60 分钟的旧数据。静态搜索选项不是实时列表。

## 文档

- [更新日志](CHANGELOG.md)
- [文档索引](docs/README.md)
- [架构与资源边界](docs/architecture.md)
- [库 API 与前端接入](docs/library.md)
- [独立详情、结构化简介与图片占位契约](docs/topic.md)
- [HTTP API](docs/api.md) / [OpenAPI JSON](docs/openapi.json)
- [部署和环境变量](docs/deployment.md)
- [1.x → 2.x 迁移](docs/migration.md)
- [测试、基线与上游验证](docs/validation.md)
- [交接说明](docs/handoff.md)

包消费验收：`npm run verify:package`。Docker：`docker build -t dmhy-api .`。

本项目不下载资源，不绕过验证码或封禁，不提供跨实例共享缓存。公开部署请设置访客限制，并遵守上游规则及适用法律。
