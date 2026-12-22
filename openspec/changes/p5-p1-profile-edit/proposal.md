# P1-12 个人资料编辑

## Why

用户需要维护本人展示身份。

## What Changes

- 首版允许修改本人显示名。
- 编辑时去除首尾空白，长度须为 1–200，非法输入直接拒绝，禁止静默回退为用户名，从会话确定账户，更新后刷新认证显示信息，用户名只读。
- 历史评论和活动按账户 ID 读取最新显示名。

## Capabilities

### New Capabilities

- `profile-edit` 个人资料编辑。

### Modified Capabilities

无。

## Impact

涉及个人设置、Auth.cs、会话信息。前置变更编号见[实施计划](../../../docs/plan/p5-ui.md)，本项依赖为P0-08。
