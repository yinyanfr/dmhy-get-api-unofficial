# 文档索引

| 文档                               | 内容                                       |
| ---------------------------------- | ------------------------------------------ |
| [architecture.md](architecture.md) | 模块职责、缓存、调度、取消及安全边界       |
| [library.md](library.md)           | 导出、客户端配置、错误处理和服务端实例复用 |
| [api.md](api.md)                   | HTTP 参数、响应、元数据、状态码            |
| [topic.md](topic.md)               | 独立详情、简介安全渲染、文件和图片占位契约 |
| [openapi.json](openapi.json)       | 可机器读取的 OpenAPI 3.1，生产服务同源读取 |
| [deployment.md](deployment.md)     | 命令、环境变量、Docker、代理及单实例限制   |
| [migration.md](migration.md)       | 与 1.x 的兼容性变化                        |
| [validation.md](validation.md)     | 基线、离线验证及真实上游核查结果           |
| [handoff.md](handoff.md)           | 新前端 session 的接入与验收入口            |

所有配置以 `src/client/client.ts`、`src/http/config.ts` 为实现依据。文档不承诺真实上游持续可用。
