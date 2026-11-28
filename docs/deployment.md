# 部署

## 命令

```sh
npm ci
npm run dev           # 开发，tsx watch
npm run typecheck     # 源码、测试及 TS 脚本
npm run lint
npm run format:check # Prettier 配置独立，不再依赖 Umi
npm test             # 默认禁止真实上游 fetch
npm run build        # 清理本仓库 dist，tsc，复制静态 JSON
npm start            # 生产：node dist/server.js
npm run verify:package
npm run verify:docker # 构建本地镜像，并运行/停止独立验收容器
npm run check:upstream # 显式低频网络检查，不在默认 CI 中
```

运行要求 Node 24.x。独立服务需要 `dist/`、`docs/openapi.json`、`package.json` 和生产依赖。不要只复制 JS 漏掉 JSON 与文档。

## 环境变量

仅独立服务读取环境变量；嵌入库通过工厂参数配置，不隐式读取宿主环境。

| 变量                             | 默认值                   |
| -------------------------------- | ------------------------ |
| HOST                             | 127.0.0.1                |
| PORT                             | 20226                    |
| CORS_ORIGINS                     | 空，跨域浏览器默认不开放 |
| TRUST_PROXY                      | 空，不信任转发 IP        |
| RATE_LIMIT_MAX                   | 60                       |
| RATE_LIMIT_WINDOW_MS             | 60000                    |
| RATE_LIMIT_MAX_KEYS              | 10000                    |
| CACHE_TTL_MS                     | 600000                   |
| CACHE_MAX_AGE_MS                 | 3600000                  |
| CACHE_MAX_ENTRIES                | 500                      |
| CACHE_MAX_BYTES                  | 33554432                 |
| UPSTREAM_CONCURRENCY             | 1                        |
| UPSTREAM_INTERVAL_MS             | 2000                     |
| UPSTREAM_MAX_QUEUE               | 20                       |
| UPSTREAM_MAX_WAITERS             | 100                      |
| UPSTREAM_TIMEOUT_MS              | 15000                    |
| QUERY_TIMEOUT_MS                 | 30000                    |
| UPSTREAM_MAX_BYTES               | 5242880                  |
| BACKOFF_BASE_MS                  | 5000                     |
| BACKOFF_MAX_MS                   | 300000                   |
| UPSTREAM_TIMEZONE_OFFSET_MINUTES | 480                      |

列表值用逗号分隔：

```sh
CORS_ORIGINS=https://ui.example.com TRUST_PROXY=127.0.0.1/32 npm start
```

仅当实际反向代理来源是该地址才配置；容器网络需使用真实受控网段。不要设置 `TRUST_PROXY=true`；服务拒绝这种盲目信任。CORS 可显式设 `*`，不启用 credentials；CORS 不是鉴权或防抓取机制。

缓存、冷却及访客限流均为单进程内存态。反向代理需另加连接、请求头、整体请求速率及流量限制，避免恶意请求直接占用 Node 资源。限流存储满时拒绝新 IP，而不是驱逐现有记录绕过限制。

日志是 JSON，仅记录请求 ID、固定路由名、状态、耗时及缓存/上游状态，不默认记录 IP、查询串或完整关键词。代理访问日志也应单独检查隐私配置。

## Docker

```sh
docker build -t dmhy-api .
docker run --rm --name dmhy-api \
  -p 127.0.0.1:20226:20226 \
  -e CORS_ORIGINS=https://ui.example.com \
  dmhy-api
```

容器使用 Node 24、非 root 用户，内部绑定 `0.0.0.0`。健康检查只访问本地 `/healthz`，不会抓取上游。停止时发送 SIGTERM，默认最多等待 10 秒。

main 推送且包版本变动时自动发布镜像，详见下方发布流程。生产应按组织策略锁定镜像 digest 并定期更新系统安全补丁。

## 自动发布

`.github/workflows/publish-npm.yml` 只响应 main 的 push，比较该次 push 的 `before` 提交与当前 `package.json.version`（支持一次 push 多个提交）。版本不变就跳过；首次创建分支或首次加入 package.json 视为新版本。无法读取旧提交时直接失败，不猜测版本。

发布前需：

1. 更新 `package.json` 和 `package-lock.json` 的版本。仅支持无 build metadata（`+...`）的 SemVer，以兼容 Docker 标签。
2. 在根目录 `CHANGELOG.md` 添加唯一的 `## 版本号 — 日期`（待发布也可）标题，正文按新增、变更、修复及不兼容变更写详细条目。也支持 `## [版本号] - 日期`；不会使用其他版本或通用“未发布”条目兜底。
3. 在 npm 包设置中配置 **Trusted Publisher → GitHub Actions**：填写此仓库的 owner/repository，workflow filename 为 `publish-npm.yml`，不填 Environment（本工作流未使用 environment）。当前 npm 已按此文件名配置。使用 OIDC，无需 `NPM_TOKEN`；Node 24 自带的 npm 需支持 trusted publishing（npm ≥ 11.5.1）。如果包尚不存在，先按 npm 官方流程完成包创建及 trusted publisher 配置。
4. 允许 GitHub Actions 的 `GITHUB_TOKEN` 写入仓库内容与 packages。若 GHCR 同名包已存在，需在包设置中授予本仓库 Actions 写入权限；需要公开拉取时将包 visibility 设置为 public，工作流不会擅自修改可见性。

发布流程先复用完整离线 CI（含 tarball 与 Docker 验收），再依次：

- `npm pack` 并通过 OIDC 发布带 provenance 的公开包；稳定版使用 `latest`，预发布版使用 `next`。
- 使用 Buildx/QEMU 构建并推送 `linux/amd64` 与 `linux/arm64` 镜像，名称为 `ghcr.io/<owner>/<repository>`（全小写），标签为 `<version>` 和 `v<version>`；仅稳定版更新 `latest`。
- 创建指向本次 push SHA 的 `v<version>` 标签及 GitHub Release，上传 npm tarball；正文完整取自 CHANGELOG 对应版本，文档链接转换为该提交的绝对链接。预发布版标记为 prerelease。

发布使用不取消在途任务的并发组。多服务发布无法原子回滚：若 npm 成功而镜像或 Release 失败，应在 Actions 中 **Re-run all jobs**，不要重发相同版本的新提交。重跑会验证 npm 已存在版本的完整性，相同则跳过、不同则失败；已存在的 GitHub Release 保持不变，同名标签指向其他提交则失败。不要在旧版本发布未完成时继续推送新版本；GitHub 的 concurrency 只保留一个待运行任务，连续推送可能替换待运行版本。

工作流只在未来推送时执行，本地开发和验收不会发布；配置工作流不等于已经在 npm、GitHub 或 GHCR 完成发布。

## CI 与多实例

CI 执行安装、类型、lint、离线测试、构建、tarball 消费验收和 Docker build。依赖下载需要 registry，但测试及包运行验收不访问动漫花园。

没有 Redis、数据库或跨实例锁；多个 worker、容器和 Serverless 实例的上游流量会叠加。当前推荐单实例，不承诺自动水平扩容。
