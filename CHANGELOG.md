# 更新日志

本日志的历史条目依据 Git 提交记录整理，历史版本号依据对应提交的 `package.json`，不代表已核实 npm 发布日期。“待发布”条目为尚未发布的改动；发布工作流按版本标题提取完整正文作为 Release notes。

## 2.0.0 — 待发布

### 新增

- 无启动副作用的 `createDMHYClient` 库入口，以及独立的 HTTP app/router 工厂入口。
- 实例级缓存、LRU 与字节预算、同键请求合并、有界队列、上游限速、失败冷却、取消及有限旧数据降级。
- 健康检查、静态 OpenAPI、Swagger、HTTP 访客限流、可信代理和可配置 CORS。
- 离线回归测试、独立包消费验收、Docker 验收、CI 配置及完整接口、部署和迁移文档。
- main 推送且包版本变动时，通过验收后自动发布 npm、amd64/arm64 GHCR 镜像及基于本日志的 GitHub Release。

### 变更

- 运行环境改为 Node 24.x、TypeScript、ESM；使用内置 fetch 和 Cheerio。
- 保留 `/api/list`、`/api/options` 及响应 `data`，新增 `meta`；搜索选项明确标注为 `legacy-2022` 静态快照。
- **不兼容变更**：移除全局 `app`、`dmhyRouter` 和旧抓取入口，改用工厂及客户端实例；移除前端静态托管与 SPA fallback。
- **不兼容变更**：`size` 统一为整数 bytes，`time` 改为 UTC ISO；上游无时区时间默认按 UTC+8 解释，可配置。详见 [迁移指南](docs/migration.md)。

### 修复

- 区分合法空结果、上游结构变化与访问拦截；展示字段按纯文本解析，保留完整主题 slug。
- 防止旧在途成功请求清除新故障冷却，以及并发失败缩短已有 `Retry-After`。
- 响应体清理不再阻塞错误返回、超时或关闭；取消的合并请求订阅立即移除，避免保留调用方信号。

## 1.0.0 — 2022-05-27

同日两个实现提交均使用 `1.0.0`，按提交顺序列出，不推断额外补丁版本。

### 发布准备 — [3be3c09](https://github.com/yinyanfr/dmhy-get-api-unofficial/commit/3be3c096532e23a78d19698ec11c8688a65e2db3)

原提交：`feat: release`。

- 根入口增加 `scrapeDMHYList`、`dmhyRouter` 和 Express `app` 导出。
- 增加 CORS、前端静态文件托管及 SPA fallback。
- 分类文本增加搜索高亮标签清理；列表接口增加关键词 URI 解码。
- 补充安装、库入口、抓取和解析示例，以及 Swagger、演示和前端项目链接。

### 首次实现 — [24cf87c](https://github.com/yinyanfr/dmhy-get-api-unofficial/commit/24cf87cb283451517ea68ae11772e9bbd3f86a96)

原提交：`feat: initial commit`。

- 建立 TypeScript 项目、Express HTTP 服务、列表与搜索选项接口、十分钟响应缓存及 Swagger 文档。
- 实现 DMHY HTML 抓取、列表解析、繁转简和静态搜索选项。
- 增加历史 HTML 测试样本、基础测试及构建、开发和代码风格配置。

### 仓库初始化 — [a44401f](https://github.com/yinyanfr/dmhy-get-api-unofficial/commit/a44401fa9bcd1597a56430523c3e041f480e7636)

原提交：`Initial commit`。

- 添加 README、MIT 许可证和 Git 忽略规则。
