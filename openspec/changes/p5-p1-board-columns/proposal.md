# P1-07 看板列折叠与隐藏

## Why

大量分组挤压当前任务空间。

## What Changes

- 按视图折叠、隐藏和恢复列。
- 以分组字段和选项 ID 标识列，未设置列使用独立标识，展示配置不修改工作项排序。


## Capabilities

### New Capabilities

- `board-columns` 看板列折叠与隐藏。

### Modified Capabilities

无。

## Impact

涉及BoardView.tsx、ViewConfig、服务端视图校验。前置变更编号见[实施计划](../../../docs/plan/p5-ui.md)，本项依赖为P0-11、P0-13。
