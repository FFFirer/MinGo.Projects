# P1-14 系统配置管理

## Why

全局配置需要明确的管理边界。

## What Changes

- 提供管理员专用的配置读取、编辑、保存与恢复默认。
- 首版仅开放实例显示名称，默认 MinGo Projects，按白名单校验与持久化，不暴露连接串、密钥或环境变量。
- 自定义实例名仅登录后显示。登录页和未登录标签页标题均使用 MinGo Projects。

## Capabilities

### New Capabilities

- `system-config` 系统配置管理。

### Modified Capabilities

无。

## Impact

涉及系统管理、服务端配置读写、持久化与迁移。前置变更编号见[实施计划](../../../docs/plan/p5-ui.md)，本项依赖为P0-09。
