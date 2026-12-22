# P0-08 个人设置与工具令牌

## Why

个人偏好和管理权限混杂。

## What Changes

- 头像菜单提供个人设置，迁入主题、快捷键帮助和个人工具令牌。
- 移除加宽侧栏偏好，保留紧凑表格及本人令牌签发、列表和撤销，切换账户清理敏感状态。


## Capabilities

### New Capabilities

- `personal-settings` 个人设置与工具令牌。

### Modified Capabilities

无。

## Impact

涉及AdminPage.tsx、layout.ts、P4A 回归。前置变更编号见[实施计划](../../../../docs/plan/p5-ui.md)，本项依赖为P0-06。
