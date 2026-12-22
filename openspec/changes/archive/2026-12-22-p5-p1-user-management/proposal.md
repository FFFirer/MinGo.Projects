# P1-13 系统用户管理

## Why

已有账户创建能力缺少集中管理界面。

## What Changes

- 仅初始化管理员可浏览账户、按用户名或显示名搜索并创建普通账户。
- 复用 CreateUser 和 IsAdmin，增加最小账户列表读模型，区分全局账户与项目成员，敏感字段不回传。
- 管理员设置初始密码并线下交付，提交后不再展示。首版不增加首次登录强制改密。

## Capabilities

### New Capabilities

- `user-management` 系统用户管理。

### Modified Capabilities

无。

## Impact

涉及系统管理、Program.cs、Auth.cs。前置变更编号见[实施计划](../../../../docs/plan/p5-ui.md)，本项依赖为P0-09。
