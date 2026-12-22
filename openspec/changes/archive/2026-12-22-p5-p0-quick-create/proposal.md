# P0-12 仅标题快速创建

## Why

创建工作项无需预填完整资料。

## What Changes

- 表格底部、看板列底、全局轻量浮层仅要求标题。
- 分组选项优先于默认值，不从复杂筛选猜测属性，回车后保留连续录入焦点。


## Capabilities

### New Capabilities

- `quick-create` 仅标题快速创建。

### Modified Capabilities

无。

## Impact

涉及TableView.tsx、BoardView.tsx、App.tsx。前置变更编号见[实施计划](../../../../docs/plan/p5-ui.md)，本项依赖为P0-10、P0-11。
