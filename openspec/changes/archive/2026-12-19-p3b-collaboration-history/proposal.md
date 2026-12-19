## Why

工作项缺少讨论、层级和变更来源，参与者无法追溯决策。

**3B 协作记录** · [实施路线图](../../../../docs/plan/roadmap.md) · [需求 R09](../../../../docs/design/product.md)

前置工作包括[3A](../2026-12-19-p3a-project-access/proposal.md)、[2B](../2026-12-19-p2b-table-editing/proposal.md)。

## What Changes

- 实现评论发表、只读展示和作者标识。
- 实现同项目父子关联与环检测。
- 事务写入活动并展示差异。

## Capabilities

### New Capabilities

- `collaboration-history` — 协作记录，覆盖R09。

### Modified Capabilities

无。

## Impact

涉及Comment、ParentId、Activity、工作项详情时间线。本次范围不含多父依赖图与即时聊天。
