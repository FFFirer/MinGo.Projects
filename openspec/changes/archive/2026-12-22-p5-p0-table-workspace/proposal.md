# P0-10 轻量表格与行内编辑

## Why

标题点击和编辑容易冲突。

## What Changes

- 采用 36px 默认行高、清晰横线和淡纵线，保留列显隐与行内编辑。
- 单击延迟判定，双击取消单击，F2 和触屏菜单直接进入编辑，其他字段单击编辑。


## Capabilities

### New Capabilities

- `table-workspace` 轻量表格与行内编辑。

### Modified Capabilities

无。

## Impact

涉及TableView.tsx。前置变更编号见[实施计划](../../../../docs/plan/p5-ui.md)，本项依赖为P0-05。
