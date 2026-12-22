# REST API v1

REST 的唯一根路径是 `/api/v1`，包括认证、账户、个人工具令牌管理、项目、SSE 和接收 webhook。旧 `/api/...` 和未知版本（例如 `/api/v2/projects`）返回 404，不重定向、不回退到 SPA。`/mcp`、`/health` 和静态资源路径不变。客户端与服务端需要同步发布。

浏览器使用路径为 `/api/v1` 的 HttpOnly 会话 Cookie；项目接口仍按当前账户的项目成员角色授权。个人工具 Bearer 令牌仅用于 `/mcp`，在 REST 接口使用会返回 401。写入请求继续执行同源 Origin 校验。

REST 错误使用 RFC 9457 `application/problem+json`：

```json
{
  "type": "urn:mingo:problem:version_conflict",
  "title": "Precondition Failed",
  "status": 412,
  "instance": "/api/v1/projects/PROJECT/items/ITEM",
  "code": "version_conflict",
  "traceId": "request-trace",
  "current": { "id": "ITEM", "version": 2 }
}
```

`code` 是稳定的业务错误码，`path` 是可选的字段路径。`current` 仅在已通过项目授权的 412 响应中携带当前工作项完整快照。缺少 `If-Match` 返回 428，过期版本返回 412；客户端保留草稿并让用户确认重新加载。旧的对象形式 `detail` 错误负载已删除。500 不返回异常消息、堆栈或内部配置，使用 `traceId` 关联服务端日志。

开发环境 OpenAPI 位于 `/openapi/v1.json`，工作项接口声明 412 和 428 问题响应。MCP 继续使用自身的错误协议。
