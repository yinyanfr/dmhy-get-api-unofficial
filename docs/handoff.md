# 前端 session 交接

## 版本与入口

- 包名：`dmhy-get-api-unofficial`。
- 本地版本：**2.0.0**，Node **24.x**，ESM。
- 基于提交 `3be3c09` 的工作区改动；未提交、未发布 npm、未推送镜像。
- 核心入口：`dmhy-get-api-unofficial`。
- HTTP 工厂入口：`dmhy-get-api-unofficial/http`。
- 前端仓库 `/Users/yan/Documents/GitHub/dmhy-modern-ui` 未修改。

## 接入方式

本仓库运行 `npm pack` 获得 tarball；前端通过绝对路径安装该文件，不依赖尚未发布的 npm 版本：

```sh
npm install /absolute/path/dmhy-get-api-unofficial-2.0.0.tgz
```

前端只在 Node 服务端创建并复用一个客户端：

```ts
import { createDMHYClient, DMHYError } from 'dmhy-get-api-unofficial';

export const dmhy = createDMHYClient();
const result = await dmhy.getList({ keyword: '动画', page: 1 });
// result.data: DMHYItem[]
// result.meta: fetchedAt / expiresAt / staleUntil / cache / stale
// 退出时 await dmhy.close()
```

主要类型：`DMHYQuery`、`NormalizedQuery`、`DMHYItem`、`ListResult`、`ListMeta`、`SearchOptions`、`OptionsResult`、`DMHYClient`、`DMHYErrorCode`。

无需额外部署爬虫 HTTP 服务。不要从浏览器直接调用库，不要在每次请求创建实例。宿主仍需在对外接口实现访客限流和输入边界；库的上游保护不等于访客限流。

## 默认策略与显示语义

- 缓存新鲜期 10 分钟，最多 500 条/估算 32 MiB JSON。
- 上游并发 1，启动间隔至少 2 秒，排队上限 20，同键最多 100 个等待者。
- 网络阶段 15 秒，总期限 30 秒，失败冷却 5 秒至 5 分钟，无自动重试。
- 特定故障可返回自抓取起不满 60 分钟的旧数据，`meta.stale=true`；建议 UI 展示更新时间和旧数据提示。
- `time` 为 UTC ISO；上游原始时间默认按 UTC+8 解释，可配置，尚无官方时区保证。
- 标题等均是纯文本；仍使用前端文本渲染。
- `size` 为整数 bytes，计数不可知时省略。
- ID 保留完整 slug，不要假定纯数字。
- 搜索选项为 `legacy-2022` 静态快照，已知字幕组不完整；不要用其作为 ID 校验白名单。

错误处理和参数详见 [api.md](api.md)，破坏性变化见 [migration.md](migration.md)。

## 验收与产物

完整命令与真实上游验证边界见 [validation.md](validation.md)。

- 离线测试：**102 项通过**（含 20 项发布自动化测试）；类型检查、ESLint、Prettier、生产构建通过。
- 独立 tarball 安装、Node 导入、严格 TypeScript 声明解析、模拟查询、静态 JSON、HTTP 工厂、生产服务及 SIGTERM 验收通过。
- Docker：本地 `dmhy-api:local` 构建及非 root 容器运行检查通过，验收容器已停止；未推送。
- `npm audit`：重构后已知依赖漏洞 **0 项**。
- 真实上游：2026-11-28 列表、中文分类搜索、分页升序、合法空结果及高级选项检查通过。

本仓库根目录交付本地 tarball（忽略文件，不纳入 Git）：

```sh
npm install /Users/yan/Documents/GitHub/dmhy-get-api-unofficial/dmhy-get-api-unofficial-2.0.0.tgz
```

重新生成：在本仓库执行 `npm pack`。`npm run verify:package` 还会保留独立临时消费者及它验证的 tarball，并在终端输出绝对路径。

本地产物已包含代码审查后的三项修复：并发冷却保护、非阻塞响应体清理、可移除的取消订阅。版本仍为尚未发布的 2.0.0；若已安装此前的本地 tarball，需重新安装更新后的文件。

GitHub Actions 已配置，但未推送，所以没有声称远程 CI 已实际运行。没有保留后台服务，也没有修改前端仓库。
