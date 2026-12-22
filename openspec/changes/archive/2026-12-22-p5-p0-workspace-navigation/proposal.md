# P0-05 顶部导航与项目切换

## Why

项目侧栏占用表格宽度。

## What Changes

- 改为固定双层顶部导航和工作区独立滚动。
- 上层 48px 放项目搜索下拉、新建、全部项目、视图与账户，下层 44px 放查询和视图工具。


## Capabilities

### New Capabilities

- `workspace-navigation` 顶部导航与项目切换。

### Modified Capabilities

无。

## Impact

涉及Sidebar.tsx、App.tsx、Toolbar.tsx。前置变更编号见[实施计划](../../../../docs/plan/p5-ui.md)，本项依赖为P0-04。
