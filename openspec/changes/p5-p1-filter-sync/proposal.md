# P1-02 筛选条件双向同步

## Why

菜单和表达式容易产生语义偏差。

## What Changes

- 可视化菜单、紧凑条件标签和表达式双向同步。
- 以有效筛选树为唯一提交源，按 ID 解析同名选项，过量标签收纳为 +N。


## Capabilities

### New Capabilities

- `filter-sync` 筛选条件双向同步。

### Modified Capabilities

无。

## Impact

涉及FilterEditor.tsx、Toolbar.tsx、query.ts。前置变更编号见[实施计划](../../../docs/plan/p5-ui.md)，本项依赖为P1-01。
