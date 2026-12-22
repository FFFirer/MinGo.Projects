# P1-06 看板卡片展示配置

## Why

不同看板关注的属性不同。

## What Changes

- 每视图可调整卡片字段顺序及编号、摘要、评论数开关。
- 复用 cardFields 并补充可选配置，批量读取授权评论数，隐藏空值及重复分组字段。


## Capabilities

### New Capabilities

- `card-content` 看板卡片展示配置。

### Modified Capabilities

无。

## Impact

涉及BoardView.tsx、ViewSettingsDialog.tsx、ViewConfig。前置变更编号见[实施计划](../../../docs/plan/p5-ui.md)，本项依赖为P0-11、P0-13。
