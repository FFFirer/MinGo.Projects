## Why

创建工作项或评论后若响应丢失，If-Match 无法防止重试创建副本。

## What Changes

**BREAKING** 创建工作项和评论必须携带幂等键，Web 与 CLI 按逻辑操作生成并复用。

首批覆盖工作项创建和评论新增。REST 要求 Idempotency-Key，MCP 要求 idempotencyKey，CLI 支持传入并在重试时复用。

## Capabilities

### New Capabilities

- `write-idempotency` — 写入幂等

### Modified Capabilities

无。

## Impact

Items、Collaboration、MCP、CLI、REST 和 SQLite；不覆盖令牌签发。沿用个人令牌与账户当前权限一致的策略，暂不引入 Workspace 实体。
