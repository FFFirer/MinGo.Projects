## Why

用户需要在表格和看板复用搜索、筛选和排序，避免不同页面出现不同结果。

**2C 查询工具栏** · [实施路线图](../../../../docs/plan/roadmap.md) · [需求 R04、R05](../../../../docs/design/product.md)

前置工作包括[2A](../2026-12-19-p2a-saved-views/proposal.md)。

## What Changes

- 统一搜索、条件组、排序和分组操作。
- 实现保存、重置和链接分享。
- 隔离分页游标并丢弃过期响应。

## Capabilities

### New Capabilities

- `query-toolbar` — 查询工具栏，覆盖R04、R05。

### Modified Capabilities

无。

## Impact

涉及SolidJS 2 工具栏、查询客户端、视图配置与路由。本次范围不含匿名公开分享。
