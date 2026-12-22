# P1-01 查询表达式与自动补全

## Why

熟练用户需要快速组合查询。

## What Changes

- 支持显式表达式模式、字段、运算符和类型化值补全。
- 复用 FilterNode，定义字段键、引号转义、逻辑括号和 AND/OR 语法，普通搜索保留字面量。


## Capabilities

### New Capabilities

- `query-expression` 查询表达式与自动补全。

### Modified Capabilities

无。

## Impact

涉及query.ts、Toolbar.tsx。前置变更编号见[实施计划](../../../docs/plan/p5-ui.md)，本项依赖为P0-13。
