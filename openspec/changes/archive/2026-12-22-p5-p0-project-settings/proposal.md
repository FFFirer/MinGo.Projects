# P0-07 项目设置与字段集中管理

## Why

字段定义与视图布局容易混淆。

## What Changes

- 把基本资料、字段定义、成员、视图管理和危险操作迁至独立项目设置。
- 项目设置独占字段新增、改名、类型及选项管理，遵守现有字段变更限制，列操作仍在视图内。


## Capabilities

### New Capabilities

- `project-settings` 项目设置与字段集中管理。

### Modified Capabilities

无。

## Impact

涉及SettingsDialog.tsx、ViewSettingsDialog.tsx。前置变更编号见[实施计划](../../../../docs/plan/p5-ui.md)，本项依赖为P0-06。
