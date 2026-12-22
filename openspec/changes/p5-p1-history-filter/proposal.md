# P1-10 评论与活动时间线筛选

## Why

频繁字段变更会淹没评论。

## What Changes

- 时间线提供全部、仅评论和仅活动。
- 复用现有记录与顺序，分页时继续获取匹配类型，弱化字段变更提示。


## Capabilities

### New Capabilities

- `history-filter` 评论与活动时间线筛选。

### Modified Capabilities

无。

## Impact

涉及DetailDrawer.tsx、协作记录查询。前置变更编号见[实施计划](../../../docs/plan/p5-ui.md)，本项依赖为P0-14。
