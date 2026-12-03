# 前端 session 交接

## 版本与入口

- 包名：`dmhy-get-api-unofficial`。
- 版本：**2.1.1**，Node **24.x**，ESM；Issue #2 修复的远程发布状态见 [validation.md](validation.md)。
- 2.1.1 已于 2026-12-03 发布，npm `latest` 为 2.1.1；发布提交 `d9bc548`，GHCR 双架构及 Release 附件均已核验。
- 详情能力已从 `feat/topic-details` 合并 main；2.1.0 已于 2026-12-03 发布至 npm、GHCR 和 [GitHub Release](https://github.com/yinyanfr/dmhy-get-api-unofficial/releases/tag/v2.1.0)，发布提交为 `31ae743`。完整验收记录见 [validation.md](validation.md)。
- 核心入口：`dmhy-get-api-unofficial`。
- HTTP 工厂入口：`dmhy-get-api-unofficial/http`。
- 前端仓库 `/Users/yan/Documents/GitHub/dmhy-modern-ui` 未修改。

## 接入方式

正式版本从 npm 安装；本地开发可通过 `npm pack` 生成的 tarball 安装：

```sh
npm install dmhy-get-api-unofficial@2.1.1
# 或本地产物：
# npm install /absolute/path/dmhy-get-api-unofficial-2.1.1.tgz
```

前端只在 Node 服务端创建并复用一个客户端：

```ts
import { createDMHYClient, DMHYError } from 'dmhy-get-api-unofficial';

export const dmhy = createDMHYClient();
const result = await dmhy.getList({ keyword: '动画', page: 1 });
const topic = await dmhy.getTopic('732031_Seitokai_ni_mo_Ana_wa_Aru!_08_1080p');
// topic.data: DMHYTopic；topic.meta 与列表相同。
// result.data: DMHYItem[]
// result.meta: fetchedAt / expiresAt / staleUntil / cache / stale
// 退出时 await dmhy.close()
```

主要类型：`DMHYQuery`、`NormalizedQuery`、`DMHYItem`、`ListResult`、`ListMeta`、`SearchOptions`、`OptionsResult`、`DMHYClient`、`DMHYErrorCode`，以及 `DMHYTopic`、`TopicResult`、`TopicFile`、`TopicContentNode`、`TopicContentTag`。

独立详情 HTTP 为 `GET /api/topic/:slug`。返回结构化简介、文件路径及大小、规范化磁力/BTIH 和可选的会员种子链接。**图片仅占位、不返回第三方 URL、不支持代理**；消费者不能让浏览器自行访问图床。完整接入和安全契约见 [topic.md](topic.md)。本库不实现前端页面路由。

简介渲染须区分 `container → div` 和 `paragraph → p`，避免 SSR 无效嵌套。正文里的 CSS 类不参与正式元数据提取；文件列表存在但结构未知时返回解析错误，不当作零文件。

2.1.1 兼容缺名文件列表：任一文件或目录缺名时省略整个 `files`，返回 `filesUnavailableReason: "missing-name"`；其余详情可正常展示。可显示“文件信息不完整”，不要显示“零文件”或猜测名称。未知结构和超限仍报错，大小不单独返回，访问和缓存边界不变。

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

- 2.1.0：**203 项离线测试通过**，类型/lint/格式及独立包验收通过；完整范围见 [validation.md](validation.md)。
- 2.1.1：**222 项离线测试通过**，本地类型/lint/格式/独立包及远程 Docker 验收通过；公开 npm 安装后的缺名契约和缓存测试通过，无新增真实上游请求。
- 独立 tarball 安装、Node 导入、严格 TypeScript 声明解析、模拟查询、静态 JSON、HTTP 工厂、生产服务及 SIGTERM 验收通过。
- Docker：本机 daemon 未运行，本地验收受阻；远程分支 CI 已通过 Docker 非 root 运行及接口验收。发布工作流还会重新执行完整检查；远程记录见 [validation.md](validation.md)。
- `npm audit`：重构后已知依赖漏洞 **0 项**。
- 真实上游：2026-11-28 列表、中文分类搜索、分页升序、合法空结果及高级选项检查通过。
- 真实详情：2026-12-03 单次示例查询通过，1 个文件、2 张图片占位；未加载图片或下载种子。
- 不存在资源：真实上游返回 HTTP 200 提示页，已按站点/面板/精确提示联合识别并增加离线回归，对外仍为 `TOPIC_NOT_FOUND` / HTTP 404。
- 2.1.0 历史发布验收：npm 当时的 `latest` 为 2.1.0，包含 provenance。公开 npm 安装、模拟详情/缓存/容器节点验证通过，Release 附件与 npm tarball 的 SHA-512 integrity 一致。
- 2.1.0 历史镜像验收：GHCR `2.1.0`、`v2.1.0` 及当时的 `latest` 已确认含 amd64/arm64，index digest 为 `sha256:bc055ac36ab9bf2eef088d15fb2f99057786c7aa1ed7c960f3f55aa3e6bc7136`；没有声称本机双架构运行验收。

本仓库可生成本地 tarball（忽略文件，不纳入 Git）：

```sh
npm install /Users/yan/Documents/GitHub/dmhy-get-api-unofficial/dmhy-get-api-unofficial-2.1.1.tgz
```

重新生成：在本仓库执行 `npm pack`。`npm run verify:package` 还会保留独立临时消费者及它验证的 tarball，并在终端输出绝对路径。

2.1.0 保留并发冷却保护、非阻塞响应体清理、可移除的取消订阅。此前安装的 2.0.0 不包含详情 API；需精确升级，或在测试环境安装本次新 tarball，不要继续使用旧文件。

本地 2.1.0 tarball 已包含详情审查后的元数据作用域、容器节点和文件列表识别修复；安装过旧的同版本本地产物时，需要重新安装更新文件，并在节点映射中支持 `container`。

2026-12-03 已按用户授权完成 2.1.0 发布及 Issue #1 回复关闭。2.1.1 修复已提交、推送、合并 main 并发布，远程验收完成；Issue #2 未自动关闭。没有修改前端仓库。
