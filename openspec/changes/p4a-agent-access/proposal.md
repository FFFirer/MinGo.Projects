## Why

应用内工具契约就绪后，外部调用仍需身份、权限收窄、撤销和审计。

**4A Agent 与 CLI** · [实施路线图](../../../docs/plan/roadmap.md) · [需求 R12](../../../docs/design/product.md)

前置工作包括[1F](../archive/2026-12-19-p1f-mcp-contract/proposal.md)、[3A](../archive/2026-12-19-p3a-project-access/proposal.md)、[3B](../archive/2026-12-19-p3b-collaboration-history/proposal.md)、[3C](../archive/2026-12-19-p3c-live-updates/proposal.md)、[3D](../archive/2026-12-19-p3d-self-hosting/proposal.md)。本项按需启动。

## What Changes

- 实现限定项目和读写范围的令牌签发与撤销。
- 接入 MCP 和 CLI 的发现、查询、创建与局部更新。
- 记录工具调用来源和结果。

## Capabilities

### New Capabilities

- `agent-access` — Agent 与 CLI，覆盖R12。

### Modified Capabilities

无。

## Impact

涉及令牌存储与管理页、MCP 传输层、CLI 和审计记录。本次范围不含代替用户运行 Agent 作业。
