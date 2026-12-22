## Context

Program.cs 已注册 OpenAPI，现有 /api 路由和 Fault 响应缺少稳定的版本边界。

## Goals / Non-Goals

公开 /api/v1 并统一 RFC 9457 错误，删除未版本化 REST 路由及原错误格式，更新 Web 客户端与 OpenAPI。

不调整 Token 授权范围，不引入 Workspace 实体。

## Decisions

认证、项目、令牌和 SSE 路径统一迁入 /api/v1，同步更新来源校验、Cookie、授权策略、Location 和 Web 请求路径。显式注册版本，未知版本返回 404，禁止 SPA 回退。/mcp、健康检查与静态资源保持原协议。

v1 使用 application/problem+json，含 type、title、status、instance、code、traceId，可选 path 及 current。统一处理绑定、验证、认证、授权、路由和异常，500 隐去内部细节。

## Risks / Trade-offs

客户端和服务端须同步发布。更新端到端测试、示例和 OpenAPI，删除原错误解析分支。
