# P1-08 表格列拖动与调宽

## Why

调整列宽需要即时看到结果。

## What Changes

- 拖动表头排序并拖动边缘调整宽度。
- 复用 columns 配置，保留现有键盘可达设置入口，区分拖动和点击排序。


## Capabilities

### New Capabilities

- `table-columns` 表格列拖动与调宽。

### Modified Capabilities

无。

## Impact

涉及TableView.tsx、ViewSettingsDialog.tsx。前置变更编号见[实施计划](../../../docs/plan/p5-ui.md)，本项依赖为P0-10、P0-13。
