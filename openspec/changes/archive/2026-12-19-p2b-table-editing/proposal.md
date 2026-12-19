## Why

用户目前只能编辑状态，维护自定义字段和正文需要离开页面。

**2B 表格与详情** · [实施路线图](../../../../docs/plan/roadmap.md) · [需求 R02、R03、R06](../../../../docs/design/product.md)

前置工作包括[1D](../2026-12-19-p1d-typed-field-values/proposal.md)、[2A](../2026-12-19-p2a-saved-views/proposal.md)。

## What Changes

- 实现快速添加与行内键盘编辑。
- 接入项目设置、字段配置及列显隐和宽度。
- 实现详情抽屉及安全 Markdown 预览。

## Capabilities

### New Capabilities

- `table-editing` — 表格与详情，覆盖R02、R03、R06。

### Modified Capabilities

无。

## Impact

涉及web/src 表格、字段编辑器、项目设置、详情抽屉。本次范围不含批量导入和富文本协同。
