## Context

Application 多个 partial Workspace 共享状态和依赖，REST 与 MCP 难以单独测试各业务边界。

## Goals / Non-Goals

按项目与成员、字段、工作项与协作、查询与视图、身份与令牌拆分用例服务，保持单体部署。

不调整 Token 授权范围，不引入 Workspace 实体。

## Decisions

先建立 HTTP 与 MCP 行为基线，再逐组提取 scoped 服务。通过显式构造参数共享当前身份、权限策略和同一请求的 ProjectsDb。移除 Workspace 应用服务及其注册，调用方直接注入用例服务。

由顶层写用例控制事务，内部协作服务不独立提交。移动、活动、幂等和 Outbox 在相关能力启用后共享事务。依赖检查禁止应用层引用传输层。

## Risks / Trade-offs

入口与服务同步切换，避免循环依赖和重复授权实现。不引入微服务、消息中间件或数据库迁移。
