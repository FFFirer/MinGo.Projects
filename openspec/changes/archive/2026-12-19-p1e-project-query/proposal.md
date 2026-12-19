## Why

浏览器只按标题过滤，视图和工具需要相同的检索语义。

**1E 统一查询** · [实施路线图](../../../../docs/plan/roadmap.md) · [需求 R04](../../../../docs/design/product.md)

前置工作包括[1D](../2026-12-19-p1d-typed-field-values/proposal.md)。

## What Changes

- 实现搜索、归档范围和 AND/OR 条件树。
- 实现类型操作符及空值语义。
- 实现稳定排序、分组计数和分页。

## Capabilities

### New Capabilities

- `project-query` — 统一查询，覆盖R04。

### Modified Capabilities

无。

## Impact

涉及POST items/query、应用查询 DTO、EF 表达式与 SQLite 索引。本次范围不含独立搜索服务。
