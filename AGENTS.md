# 项目目标与交接

- 本仓库已完成 2.0.0 重构，2.1.0 详情能力及 2.1.1 文件缺名修复已合并 main 并发布；公开前端位于 `/Users/yan/Documents/GitHub/dmhy-modern-ui`，不越界修改前端仓库。
- 同时提供「独立爬虫 HTTP 服务」和「全栈应用服务端直接引用的 npm 库」；前端不必另部署爬虫服务。
- `comic-dl` 是另一个项目，不迁入下载、书架或插件功能。
- 实施进度见 `plan.md`，详细接口、部署、验证与交接见 `docs/`。

## 当前实现

- Node 24.x、TypeScript、ESM 单构建，npm + package-lock.json。
- `src/index.ts` 是无网络/监听/后台任务副作用的核心入口，导出 `createDMHYClient`、parser、类型和错误。
- `src/http/index.ts` 是独立 HTTP 子入口，导出 app/router 工厂；`src/server.ts` 显式启动和关闭服务。
- 客户端实例持有十分钟缓存、LRU/字节预算、同键合并、有限等待队列、上游并发/间隔和失败冷却。复用一个实例才能共用这些保护。
- 固定上游 `https://share.dmhy.org/topics/list` 和经过严格 slug 校验的 `/topics/view/<slug>.html`；列表与详情共用调度、缓存总预算及冷却。详情重定向另限定同路径，内置 fetch，超时/取消及解压后响应大小限制。
- 详情返回白名单结构化简介和文件路径；图片仅占位、不返回第三方 URL、不代理。种子链接只提取公开页面信息及访问标识，不下载、不验证会员权限。完整契约见 `docs/topic.md`。
- 可识别的文件列表任一文件/目录缺名时省略整个 `files`，返回 `filesUnavailableReason: "missing-name"`；其余详情可用。未知结构、非法路径及超限仍报错，不伪造文件名或零文件。
- Cheerio 纯解析，不执行脚本或加载资源；标题等展示字段纯文本并繁转简，详情简介/代码/文件名保持原文，ID 保留完整 slug。
- 无表格不自动等同空结果；真实空页需站点标题、搜索表单和精确提示联合识别。结构变化、拦截和合法空结果分开处理。
- `size` 为整数 bytes；`time` 为 UTC ISO，默认将上游无时区日期按 UTC+8 解释（可配置假设，未获官方时区承诺）。
- `src/data/options.json` 是 `legacy-2022` 静态快照，2026-11-28 核查确认字幕组已变化；不可宣称实时，不用作 ID 白名单。
- HTTP 保留 `GET /api/list`、`GET /api/options` 和 `{ data, meta }`；默认 `127.0.0.1:20226`，健康 `/healthz`，OpenAPI `/api/doc`，Swagger `/swagger`。
- 无前端静态文件或 SPA fallback；访客限流、可信代理和 CORS 属于 HTTP 层。
- OpenAPI 来自 `docs/openapi.json`，编译后服务依然可用，不扫描源码注释。

## 命令与验收

- 安装 `npm ci`；开发 `npm run dev`；生产 `npm run build` 后 `npm start`。
- `npm run typecheck`、`npm run lint`、`npm run format:check`、`npm test`。
- 默认测试离线且全局 fetch 被拦截；真实上游检查仅显式运行 `npm run check:upstream`，不可压力测试。
- `npm run verify:package` 打包后在独立临时消费者安装，验证导入、类型、模拟查询、JSON、HTTP 工厂和生产服务退出。
- `npm run verify:docker` 本地构建并运行临时验收容器，结束后只停止该容器，不推送镜像。
- 历史及详情 HTML 样本在 `test/fixtures/`；默认测试离线，真实详情核查的日期和范围见 `docs/validation.md`。
- 交付状态与真实上游验证日期/范围见 `docs/validation.md` 和 `docs/handoff.md`。

## 不变边界

- 核心导入不得监听、自动抓取或启动后台任务；不要恢复隐藏全局 app/client。
- 单进程内存态，不默认加 Redis、数据库、微服务、多实例调度。
- 不绕过验证码、封禁或访问控制。访客不可指定任意抓取 URL。
- 不自动发布 npm、推送镜像或提交代码。
