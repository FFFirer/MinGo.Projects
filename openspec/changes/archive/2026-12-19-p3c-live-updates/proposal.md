## Why

版本校验可阻止覆盖，但多人编辑还需要看到差异并在断线后恢复。

**3C 多端一致性** · [实施路线图](../../../../docs/plan/roadmap.md) · [需求 R10](../../../../docs/design/product.md)

前置工作包括[1B](../2026-12-19-p1b-work-item-lifecycle/proposal.md)、[3A](../2026-12-19-p3a-project-access/proposal.md)、[2D](../2026-12-19-p2d-board-moves/proposal.md)。

## What Changes

- 实现冲突比较和用户确认重提。
- 提供按项目授权的 SSE 订阅。
- 实现重连同步和草稿保护。

## Capabilities

### New Capabilities

- `live-updates` — 多端一致性，覆盖R10。

### Modified Capabilities

无。

## Impact

涉及SSE 项目订阅端点、Web 查询缓存与冲突面板。本次范围不含离线写入队列和自动合并正文。
