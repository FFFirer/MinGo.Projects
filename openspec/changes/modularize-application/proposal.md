## Why

Application 多个 partial Workspace 共享状态和依赖，REST 与 MCP 难以单独测试各业务边界。

## What Changes

**BREAKING** 移除 Workspace 应用服务及其注册，调用方直接注入用例服务。

按项目与成员、字段、工作项与协作、查询与视图、身份与令牌拆分用例服务，保持单体部署。

## Capabilities

### New Capabilities

- `application-modules` — 应用服务模块化

### Modified Capabilities

无。

## Impact

Application、Program 依赖注入、MCP 工具绑定与回归测试。沿用个人令牌与账户当前权限一致的策略，暂不引入 Workspace 实体。
