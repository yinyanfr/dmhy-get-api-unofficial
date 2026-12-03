# 更新日志

本日志的历史条目依据 Git 提交记录整理，历史版本号依据对应提交的 `package.json`，不代表已核实 npm 发布日期。“待发布”条目为尚未发布的改动；发布工作流按版本标题提取完整正文作为 Release notes。

## 2.1.1 — 2026-12-03

### 修复

- 修复 [Issue #2](https://github.com/yinyanfr/dmhy-get-api-unofficial/issues/2)：正式文件列表中任一文件或目录缺名时，不再导致整个详情失败；省略整个 `files`，返回可选的 `filesUnavailableReason: "missing-name"`，保留其他有效详情。不伪造文件名、部分列表或零文件；未知结构及解析超限仍报错。

### 升级

- 服务端精确安装 `dmhy-get-api-unofficial@2.1.1`；从 2.1.0 升级无需修改已有文件条目类型。消费者可在缺名标记存在时显示“文件信息不完整”，不可将缺失的 `files` 视为零文件。
- 公共类型、OpenAPI、渲染示例及独立包验收同步更新；图片仍仅占位，调度、缓存预算及访问限制不变。

## 2.1.0 — 2026-12-03

### 新增

- 为 [Issue #1](https://github.com/yinyanfr/dmhy-get-api-unofficial/issues/1) 增加 `client.getTopic(slug, { signal })` 与 `GET /api/topic/:slug`；详情可直接查询，不依赖列表或前端先前访问。
- 公开 `DMHYTopic`、`TopicResult`、简介/文件类型、`parseDMHYTopic`、`parseTopicMagnet`、slug 规范化及解析边界。
- 返回基础元信息、规范原站地址、白名单结构化简介、单文件/目录路径和大小、规范化 BTIH 与磁力，以及带会员访问标识的可选种子链接。
- 列表与详情共享调度器、间隔、队列、冷却、LRU/字节预算、同键合并、取消和有限陈旧降级；资源不存在使用独立错误与 HTTP 404，并清除确认删除的旧缓存。
- 同步 OpenAPI、消费者接入文档、离线 fixtures、共享资源和 HTTP 回归测试，以及独立 tarball 的类型/运行验收。

### 升级

- 从 2.0.0 升级为兼容性功能更新：现有列表/选项入口和返回结构不变，Node 24.x 与 ESM 要求不变。
- 服务端安装 `dmhy-get-api-unofficial@2.1.0`，列表与详情复用同一个客户端；详情页面、导航和渲染由消费者实现。
- 简介渲染器需支持 `container → div` 与 `paragraph → p`，图片只显示占位；完整白名单及边界见 [详情接入契约](docs/topic.md)。
- 已安装早期同版本本地 tarball 的消费者需重新安装正式产物，不能仅依据版本号判断其已包含审查修复。

### 修复

- 将详情元数据、标题、侧栏和下载信息限定在正式页面容器内，避免简介中的同名 CSS 类覆盖字段或伪造缺失信息。
- 为简介块容器增加 `container` 节点并映射为 `div`，不再将嵌套段落/列表转换成无效的嵌套 `p`，防止 SSR HTML 被浏览器改写。
- 文件列表必须具有可识别的列表结构；错误提示和未知布局不再被误报并缓存为空数组，同时补充缓存、HTTP、SSR 和公开类型回归验收。

### 安全与限制

- 严格验证完整 slug、编码和长度，只构造固定来源详情 URL；拒绝双重编码、路径穿越、跨源或跨资源重定向。
- 简介不返回可执行 HTML、事件属性或危险链接；增加节点、深度、文本、文件数及路径预算。
- 首版图片仅保留替代文本和占位顺序，**不返回第三方图片 URL，也不提供图片代理**；消费者不得绕过库加载图床。评论、头像和发布组 Logo 不在首版范围。
- 不自动下载种子或资源、不请求 trackers、不绕过会员、登录和访问控制；种子访问标识仅反映原站说明，不保证可下载。
- 更新传递依赖 `cross-spawn` 至现有依赖范围内的安全修复版本，修复新公告的 Windows batch 命令注入问题。

## 2.0.0 — 2026-11-28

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
