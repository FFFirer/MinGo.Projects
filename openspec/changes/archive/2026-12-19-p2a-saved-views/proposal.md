## Why

刷新会丢失布局，团队也无法通过链接定位同一个筛选结果。

**2A 视图与导航** · [实施路线图](../../../../docs/plan/roadmap.md) · [需求 R05](../../../../docs/design/product.md)

前置工作包括[1E](../2026-12-19-p1e-project-query/proposal.md)。

## What Changes

- 为存量与新项目生成默认表格和状态看板。
- 实现命名保存、复制、改名和删除保护。
- 实现项目、视图和工作项深链及配置修复。

## Capabilities

### New Capabilities

- `saved-views` — 视图与导航，覆盖R05。

### Modified Capabilities

无。

## Impact

涉及View 迁移、项目视图 API、SolidJS 2 和 @solidjs/router 2。本次范围不含私有视图和跨项目复制。
