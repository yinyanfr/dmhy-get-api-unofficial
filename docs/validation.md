# 验证记录

最新验证日期：**2026-12-03**。已发布的 2.1.0 与 Issue #2 待发布修复分别记录；本地验证、CI 与远程发布结果不互相替代。下方历史验证记录保留其原始日期及范围。

## 2.1.1 / Issue #2：文件列表缺名

- 分支 `fix/issue-2-missing-file-names` 已合并 main；2.1.1 已发布，发布提交及 `v2.1.1` 标签为 `d9bc548fa48ca31f9fbd89ab7d4812fb4b63f8f9`。公开 npm 2.1.0 不含此修复。
- 222 项离线测试通过；typecheck、ESLint、Prettier 及独立 tarball 的构建、公共类型/解析器、HTTP 工厂和生产服务退出验收通过。
- 新增合成缩减 fixture，按 Issue #2 报告的图标、大小和空白但缺少名称的结构建模；不是该资源的实时 HTML 抓取。本轮没有请求真实上游或在本机运行 Docker。
- 覆盖单条/部分/全部缺名、嵌套文件和目录缺名；缺名时省略整个 `files` 并返回 `filesUnavailableReason: "missing-name"`，其余详情可用。公共客户端缓存命中和 HTTP 200/JSON/OpenAPI 均有回归。
- 缺少容器、明确空列表、完整列表不返回缺名标记；未知结构、隐藏的非直接嵌套条目、非法路径及节点/文本/深度/条目/路径预算超限仍报错，不因缺名而短路检查。

### 2.1.1 远程发布验收（2026-12-03）

- [分支 CI #47103430969](https://github.com/yinyanfr/dmhy-get-api-unofficial/actions/runs/47103430969) 和 [发布工作流 #47103665298](https://github.com/yinyanfr/dmhy-get-api-unofficial/actions/runs/47103665298) 全部通过，包含 222 项测试及独立包/Docker 运行验收。
- npm 发布后曾短暂处于 processing 状态，公开查询返回 404；随后确认 `dmhy-get-api-unofficial@2.1.1` 可安装，`latest` 为 2.1.1，registry 提供 SLSA provenance。没有重复发布。
- [GitHub Release v2.1.1](https://github.com/yinyanfr/dmhy-get-api-unofficial/releases/tag/v2.1.1) 于 `2026-12-03T12:18:20Z` 发布；实际下载 npm tarball 和 Release 附件，两者均匹配 `sha512-RmIkmrGwCaYyaGpu0ShxO74hJnjD+zqAMdy6Mh74tRkZh/XocOpI10gchECZ2cECD2I36RHC1PftUbJ7hvMHYw==`。
- GHCR `2.1.1`、`v2.1.1`、`latest` 指向同一 index：`sha256:c83f9df80d552946e6e3f6329abcbe05d501be8f6dab952bf592bf636530caf6`，三个远程 manifest 均含 `linux/amd64` 和 `linux/arm64`；不声称本机双架构运行验收。
- 独立临时消费者从公开 npm 安装精确版本，使用合成 fixture 和带正确 HTML Content-Type 的模拟 fetch 验证缺名标记、`files` 缺失、标题/简介/下载字段保留和缓存命中；没有请求真实上游。
- 发布后仅补记验收记录，不修改版本号、移动标签或重新发布。Issue #2 未在本次发布操作中自动关闭。

## 2.1.0 详情能力

- 本轮 **203 项离线测试通过**（2.0.0 的 102 项保持通过，新增 101 项）；`npm ci`、typecheck、ESLint、Prettier、生产构建及独立 tarball 的 Node/严格类型/模拟详情/HTTP 工厂/生产服务退出验收通过。`npm audit` 为 0 项已知漏洞。
- 本机 Docker daemon 未运行（`~/.docker/run/docker.sock` 不存在），本地容器验收受阻；远程分支 [CI #47088529085](https://github.com/yinyanfr/dmhy-get-api-unofficial/actions/runs/47088529085) 已通过全部检查，包括 `npm run verify:docker` 的非 root 运行、本地健康/选项/文档、非法详情参数和 404 验收。该检查不访问真实上游，不等于双架构镜像或 npm 已发布。
- 新增示例单文件结构缩减 fixture、合成嵌套目录 fixture，并启用历史多文件详情样本；覆盖结构化简介、无组/缺字段、大小/时间、Base32/hex BTIH 一致性、种子访问标识及恶意内容。
- 覆盖 slug 特殊字符、一次编码、非法/双重编码及长度；必要页面结构、不存在/拦截页面和解析资源预算。
- 验证列表/详情共享调度器、启动间隔、队列/等待者、LRU/字节总预算及冷却，另覆盖同键合并、返回值隔离、取消/HTTP 断开、关闭、总期限和有限旧数据降级。
- 独立 tarball 消费者新增详情方法、纯解析器、公开类型及生产服务的非法详情参数检查；默认测试不请求真实上游。
- 安装直接使用的 `domhandler` 类型依赖后，审计发现新公告的 `cross-spawn` Windows batch 命令注入问题，已在现有依赖范围内更新该传递依赖，未进行无关的大范围升级。

真实上游核查：2026-12-03 显式调用 `getTopic` 一次，使用 issue 给出的示例 slug。成功解析一个文件、两张图片占位、时间、大小、磁力及 info hash，原站种子链接标记为会员专用。未加载图片、下载种子、请求评论/trackers；日志只输出字段存在性和计数，不记录 slug、URL、磁力或 HTML。不据此承诺所有详情布局或上游持续可用。

随后两次低频诊断同一不存在资源：先确认上游实际返回 HTTP 200 及“您訪問的主題不存在。(#3)”提示，再确认其 `.main > .ui-widget > .ui-state-error` 面板结构。已加入缩减 fixture 和 parser/client/HTTP 回归，只有站点标题、精确提示及预期面板共同匹配且无详情主体时才映射 `TOPIC_NOT_FOUND`，不猜测任意错误页。默认离线测试不重复此请求，也不进行自动轮询。

### 详情代码审查修复

新增 17 项离线回归，原有 186 项保持通过：

- 简介中嵌入伪造头部、主容器、侧栏、分类、时间/大小、文件和下载区，不覆盖或补填正式字段；正文标题不替代缺失的真实头部，文件名内链接不参与磁力提取。
- `container` 独立映射为 `div`；包含段落、列表、pre、引用及嵌套 div 的合法结构，经文档规定的固定映射生成 HTML 后，再用 HTML5 解析器解析仍保持一致，避免浏览器修复嵌套 `p`。
- 正式文件列表中的错误提示、表格、孤立条目、空容器、重复根列表、非条目子节点等均返回 `PARSE_ERROR`；只有可识别的明确空列表才返回 `[]`。
- 无法识别的文件列表不会作为成功缓存或返回旧数据；HTTP 对应 502，恢复后的有效详情可重新抓取。OpenAPI 和独立 tarball 验收包含公开的 `container` 节点。

此轮审查修复只使用本地 fixtures 和模拟 fetch，没有新增真实上游请求。

### 2.1.0 远程发布验收

2026-12-03 已合并并推送 main，[发布工作流 #47088838252](https://github.com/yinyanfr/dmhy-get-api-unofficial/actions/runs/47088838252) 全部通过，包含完整离线检查、独立包消费与 Docker 运行验收。

- 发布提交及 `v2.1.0` 标签：`31ae743871d012100993f5d8d2c820d7bd618a08`。
- npm 已发布 `dmhy-get-api-unofficial@2.1.0`，`latest` 指向 2.1.0；registry 提供 SLSA provenance attestation。
- [GitHub Release v2.1.0](https://github.com/yinyanfr/dmhy-get-api-unofficial/releases/tag/v2.1.0) 于 `2026-12-03T10:47:15Z` 发布，包含完整版本 CHANGELOG 正文及 tarball。实际下载 npm tarball 和 Release 附件，两者均匹配 registry 的 SHA-512 integrity：`sha512-cmgF+JFHw6bXT56b1SM2e3Vsu4cMYm52Skjy6OmsXK5a5TDYRNpXxPJJ6f6OfbMTXaF4bIgjhL1j450MerMSQQ==`。
- GHCR 的 `2.1.0`、`v2.1.0`、`latest` 均指向同一 OCI index：`sha256:bc055ac36ab9bf2eef088d15fb2f99057786c7aa1ed7c960f3f55aa3e6bc7136`。远程 manifest 确认包含 `linux/amd64` 与 `linux/arm64`；未在本机分别运行两种架构。
- 在独立临时消费者从公开 npm registry 安装精确版本，验证 Node 导入、独立详情查询、缓存命中及 `container` 节点。查询使用本地 fixture 与模拟 fetch，没有新增真实上游请求。

发布后的记录更新不修改版本号、发布标签或不可变产物，也不重新发布 npm。工作流有 action 内置 Node 20 弃用提示（runner 已强制 Node 24），不影响本次验收；action 主版本升级留待独立维护。

## 旧版本基线

环境 Node v24.14.1、npm 11.16.0：

| 检查                      | 结果                                                                                     |
| ------------------------- | ---------------------------------------------------------------------------------------- |
| `npm ci`                  | 通过，旧依赖 58 项审计漏洞（6 low、22 moderate、27 high、3 critical）                    |
| `npm test -- --runInBand` | 通过，只有 1 项 truthy 断言，不能证明字段正确                                            |
| `npm run build`           | 通过                                                                                     |
| 旧产物解析历史样本        | 80 条；计数可变 NaN，bytes 可带小数，时间依赖宿主 TZ                                     |
| 旧文档/入口检查           | 根导入创建 app，Swagger 扫描 .ts，未配置 exports/types，静态前端路径不能作为独立服务依赖 |

保留两个历史 HTML 样本至 `test/fixtures/`；2.0.0 时详情样本仅作历史资料，2.1.0 已将其纳入详情解析回归测试。

## 新版本离线检查

验收命令：

```sh
npm ci
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
npm run verify:package
npm audit
npm run verify:docker
```

测试以假时钟和注入 fetch 覆盖：

- 历史 80 条代表字段、简繁、实体、高亮、缺失字幕组/计数、大小和时区。
- 明确空结果、无表格的真实空结果形态、结构变化、拦截及不执行脚本。
- 中文、百分号、加号、重复/数组/对象参数、非法编码及数值边界。
- 新鲜期、过期刷新、旧数据最大年龄、LRU/字节预算、返回值隔离。
- 同键合并、并发、启动间隔、有限队列/等待者、过载、冷却增长/上限/恢复。
- 调用者取消隔离、所有调用者离开、排队总期限、网络和流读取超时、关闭及定时器释放。
- HTTP 成功结构、健康、文档、CORS、代理、访客限流容量、错误映射及 404。

`npm test` 的全局 fetch 默认抛错；需要显式注入，避免误访问真实上游。HTTP 测试只使用本机临时端口。

包验收使用 `npm pack` 实际 tarball，在独立临时消费者执行 Node 导入、模拟查询、静态 JSON、TypeScript NodeNext 声明解析、HTTP 工厂、独立生产服务与 SIGTERM。不会从消费者引用仓库源码。

Docker 验收构建本地镜像并创建独立临时容器，检查非 root、健康、静态选项、文档和 404，然后停止该容器；不调用上游，不推送镜像。

最终执行结果与 tarball 路径见 [handoff.md](handoff.md)。

本地执行结果：**102 项测试全部通过**（含下方 20 项发布自动化测试），typecheck、ESLint、Prettier、build 和打包消费验收通过；Docker 构建及非 root 容器本地路由检查通过；重构后 `npm audit` 为 **0 项已知漏洞**。Docker 容器验收后已停止，没有后台爬虫任务。远程 GitHub Actions 未运行。

## 代码审查后的回归修复

新增 13 项离线回归测试，原有 69 项保持通过：

- 并发 `429 + Retry-After: 60` 后，旧在途请求成功不能解除冷却、重置失败计数；后续较短的并发失败也不能缩短已有冷却。冷却结束后的成功请求仍能正常恢复。
- 错误状态、非 HTML、超大 Content-Length、外部/同源重定向的响应体即使 `cancel()` 永不完成，也不能阻塞错误返回或后续请求。
- 流读取超限时清理拒绝或挂起不覆盖原错误；重定向后仍可超时，显式关闭也不等待挂起的清理。
- 同键反复加入/取消后，剩余订阅仍可正常合并、受容量限制并获得独立结果。
- 独立 Node 子进程通过 GC 和 V8 堆对象计数验证：共享请求仍挂起时，1000 个已取消调用者的 AbortSignal 不再被任务持有，而不是等到任务完成才释放。

本轮回归只使用模拟 fetch，未再次访问真实上游；不改变下方真实上游核查的日期与范围。

## 发布自动化离线验证

新增 20 项测试，通过临时 Git 仓库和模拟 npm 命令覆盖版本不变跳过、跨多个提交的 push 比较、首次建分支、历史缺失、预发布渠道、非法版本、lock 版本不一致、CHANGELOG 缺失/空白/重复、完整正文及文档链接提取，以及 npm 首次发布、相同内容重跑跳过、不同内容和网络/认证错误时拒绝继续。

两份工作流通过本地 actionlint 检查。未触发远程工作流，未实际发布 npm、GHCR 镜像或 GitHub Release；OIDC 和远程权限仍需首次真实发布验收。

## 真实上游核查

地址固定为 `https://share.dmhy.org`，只做少量串行请求，阶段性核查及修正后复验，不进行负载测试。

2026-11-28 完整 `npm run check:upstream` 及随后一次独立筛选核查：

| 请求                                     | 结果                                             |
| ---------------------------------------- | ------------------------------------------------ |
| `/topics/list` 默认查询                  | 200，解析 80 条                                  |
| `keyword=动画&sort_id=2&order=date-desc` | 200，解析 80 条                                  |
| `keyword=动画&page=2&order=date-asc`     | 200，解析 80 条，返回历史日期，升序生效          |
| 不存在的测试关键词，`order=rel`          | 200，识别为合法空结果                            |
| `team_id=657&user_id=689653`             | 200，80 条，全部字幕组/上传者 ID 与筛选一致      |
| `/topics/advanced-search`                | 20 个分类、97 个字幕组、3 个排序；与旧快照不一致 |

之前还核查根路径 `/` 返回 200 列表。生产统一使用表单实际指向的 `/topics/list`。

重要发现：空搜索页可能**没有 `table#topic_list`**，只有精确空结果提示；现已要求站点标题、搜索表单和提示共同确认空结果，并补回归断言。

## 未声称验证的内容

- 字幕组/上传者组合筛选已验证一组；未逐个验证所有分类、字幕组和上传者 ID，不宣称穷尽测试。
- `rel` 已作为空查询请求被接受，但未验证非空结果的相关度算法。
- 上游 HTML 不提供明确时区标记；UTC+8 是与页面近期日期相符的可配置假设，未取得官方保证。
- 静态字幕组选项仍保留旧快照，已明确不是实时数据。
- 未测试真实上游压力、访问控制绕过、多实例共享缓存或水平扩容。
- npm audit 仅反映执行时的已知依赖公告，不等于不存在所有安全风险。
