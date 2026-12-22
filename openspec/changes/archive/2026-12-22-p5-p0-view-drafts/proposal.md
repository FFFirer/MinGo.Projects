# P0-13 共享视图与临时调整

## Why

临时探索可能污染团队配置。

## What Changes

- 提供搜索、筛选、排序、分组、修改标记、保存、另存为、重置和分享。
- 按项目与视图 ID 分离基线和内存草稿，链接仅引用已保存配置，保留分页隔离和失效配置修复。


## Capabilities

### New Capabilities

- `view-drafts` 共享视图与临时调整。

### Modified Capabilities

无。

## Impact

涉及Toolbar.tsx、query.ts、App.tsx。前置变更编号见[实施计划](../../../../docs/plan/p5-ui.md)，本项依赖为P0-05。
