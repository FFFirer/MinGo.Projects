## Context

创建工作项或评论后若响应丢失，If-Match 无法防止重试创建副本。

## Goals / Non-Goals

首批覆盖工作项创建和评论新增。REST 要求 Idempotency-Key，MCP 要求 idempotencyKey，CLI 支持传入并在重试时复用。

不调整 Token 授权范围，不引入 Workspace 实体。

## Decisions

以账户、项目、逻辑操作、键建立唯一约束，规范化目标 ID 与请求体后计算摘要。跨入口共用业务结果，各自封装响应。创建工作项和评论必须携带幂等键，Web 与 CLI 按逻辑操作生成并复用。

先验证当前身份及资源权限，再查重。SQLite 事务内原子登记、写业务、活动及结果，启用 Outbox 后同事务写事件。并发竞争等待首笔完成再读取，回滚可重试。

## Risks / Trade-offs

结果保留 24 小时后清理，过期重用可能再次写入。限制键长 1–128 个可打印 ASCII 字符，不记录凭据或原始请求。
