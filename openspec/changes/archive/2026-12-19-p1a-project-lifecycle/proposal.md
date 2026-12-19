## Why

项目只能新建和列出，已结束的项目仍占据工作区。

**1A 项目生命周期** · [实施路线图](../../../../docs/plan/roadmap.md) · [需求 R01](../../../../docs/design/product.md)

前置工作包括已验证的本地原型。

## What Changes

- 分离项目用例并公开详情与更新契约。
- 实现归档过滤及写入保护。
- 增加恢复操作并保留原型数据。

## Capabilities

### New Capabilities

- `project-lifecycle` — 项目生命周期，覆盖R01。

### Modified Capabilities

无。

## Impact

涉及Program.cs、ProjectsDb、项目 API 与 OpenAPI。本次范围不含旧 Wayfinder 数据导入。
