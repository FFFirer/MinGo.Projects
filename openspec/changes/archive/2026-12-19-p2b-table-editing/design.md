## Context

**2B 表格与详情** · [实施路线图](../../../../docs/plan/roadmap.md) · [需求 R02、R03、R06](../../../../docs/design/product.md)

前置工作包括[1D](../2026-12-19-p1d-typed-field-values/proposal.md)、[2A](../2026-12-19-p2a-saved-views/proposal.md)。

用户目前只能编辑状态，维护自定义字段和正文需要离开页面。涉及web/src 表格、字段编辑器、项目设置、详情抽屉。

## Goals / Non-Goals

- 目标为实现快速添加与行内键盘编辑、接入项目设置、字段配置及列显隐和宽度、实现详情抽屉及安全 Markdown 预览。
- 范围外包括批量导入和富文本协同。

## Decisions

使用 SolidJS 2 的局部草稿和统一字段编辑器，按字段类型生成控件。Markdown 渲染禁用原始 HTML 并过滤链接协议，图标统一用 Lucide。

## Risks / Trade-offs

重载列表会丢失焦点→按工作项与列 ID 恢复编辑位置。

## Verification

- 输入标题按 Enter 添加，再编辑单元格按 Esc时，验证只创建一条记录，取消操作不发送更新请求。
- 新增数字字段并在表格提交非法值时，验证显示字段错误并保留草稿，修正后可重试并回读。
- 滚动筛选列表后打开含脚本的正文再关闭时，验证脚本不执行，筛选、滚动和焦点保持。
