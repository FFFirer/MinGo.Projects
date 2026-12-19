## Why

现有看板只能按状态查看，无法通过优先级等字段组织和移动任务。

**2D 看板移动** · [实施路线图](../../../../docs/plan/roadmap.md) · [需求 R07](../../../../docs/design/product.md)

前置工作包括[2B](../2026-12-19-p2b-table-editing/proposal.md)、[2C](../2026-12-19-p2c-query-toolbar/proposal.md)。

## What Changes

- 支持单选字段、空列和未设置列。
- 实现跨列原子移动和失败回滚。
- 支持键盘移动和持久化手动排序。

## Capabilities

### New Capabilities

- `board-moves` — 看板移动，覆盖R07。

### Modified Capabilities

无。

## Impact

涉及工作项移动命令、Rank、看板组件与键盘菜单。本次范围不含多选字段分列和跨项目拖动。
