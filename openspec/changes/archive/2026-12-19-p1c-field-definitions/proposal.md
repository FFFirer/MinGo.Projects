## Why

原型只能在建项目时指定状态，团队无法在使用中调整分类。

**1C 字段定义** · [实施路线图](../../../../docs/plan/roadmap.md) · [需求 R03](../../../../docs/design/product.md)

前置工作包括[1A](../2026-12-19-p1a-project-lifecycle/proposal.md)。

## What Changes

- 实现定义增改、排序和默认值校验。
- 保留唯一必需状态并支持重命名和停用普通字段。
- 实现选项影响预览和原子替换。

## Capabilities

### New Capabilities

- `field-definitions` — 字段定义，覆盖R03。

### Modified Capabilities

无。

## Impact

涉及Field、Choice、项目字段管理 API。本次范围不含字段值编辑器及公式。
