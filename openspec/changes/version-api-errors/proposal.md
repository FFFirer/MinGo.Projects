## Why

Program.cs 已注册 OpenAPI，现有 /api 路由和 Fault 响应缺少稳定的版本边界。

## What Changes

**BREAKING** REST 仅提供 /api/v1，删除未版本化路由和原错误格式。

公开 /api/v1 并统一 RFC 9457 错误，删除未版本化 REST 路由及原错误格式，更新 Web 客户端与 OpenAPI。

## Capabilities

### New Capabilities

- `api-contract-v1` — API 版本与错误契约

### Modified Capabilities

无。

## Impact

Program、Fault 映射、OpenAPI、Web api.ts、冲突面板及接入文档。沿用个人令牌与账户当前权限一致的策略，暂不引入 Workspace 实体。
