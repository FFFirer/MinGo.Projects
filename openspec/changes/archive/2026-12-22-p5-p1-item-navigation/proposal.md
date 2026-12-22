# P1-05 相邻工作项导航

## Why

逐条处理时反复关闭抽屉。

## What Changes

- 提供上一条和下一条按钮。
- 沿当前筛选与排序后的展示顺序复用分页游标，切换前保护未提交正文。


## Capabilities

### New Capabilities

- `item-navigation` 相邻工作项导航。

### Modified Capabilities

无。

## Impact

涉及App.tsx、DetailDrawer.tsx、分页查询。前置变更编号见[实施计划](../../../../docs/plan/p5-ui.md)，本项依赖为P0-14、P0-13。
