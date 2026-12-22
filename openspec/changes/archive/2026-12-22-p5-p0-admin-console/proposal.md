# P0-09 系统管理入口与授权

## Why

全局管理员与项目 Owner 权限不同。

## What Changes

- 建立系统管理独立侧栏、路由守卫和服务端授权。
- 从会话获取服务端计算的管理能力，复用 IsAdmin，空页面不显示虚构数据，业务子页见 P1-13/14。


## Capabilities

### New Capabilities

- `admin-console` 系统管理入口与授权。

### Modified Capabilities

无。

## Impact

涉及AdminPage.tsx、Auth.cs、main.tsx。前置变更编号见[实施计划](../../../../docs/plan/p5-ui.md)，本项依赖为P0-06。
