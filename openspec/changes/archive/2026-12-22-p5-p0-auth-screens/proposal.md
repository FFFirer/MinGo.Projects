# P0-03 登录与初始化

## Why

两个身份入口需保持一致。

## What Changes

- 用无边框居中表单统一登录和首位管理员初始化。
- 表单宽 320–360px，窄屏自适应，复用几何标志、中文标签与现有认证守卫。


## Capabilities

### New Capabilities

- `auth-screens` 登录与初始化。

### Modified Capabilities

无。

## Impact

涉及Auth.tsx。前置变更编号见[实施计划](../../../../docs/plan/p5-ui.md)，本项依赖为P0-02。
