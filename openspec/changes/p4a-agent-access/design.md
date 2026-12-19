## Context

**4A Agent 与 CLI** · [实施路线图](../../../docs/plan/roadmap.md) · [需求 R12](../../../docs/design/product.md)

前置工作包括[1F](../archive/2026-12-19-p1f-mcp-contract/proposal.md)、[3A](../archive/2026-12-19-p3a-project-access/proposal.md)、[3B](../archive/2026-12-19-p3b-collaboration-history/proposal.md)、[3C](../archive/2026-12-19-p3c-live-updates/proposal.md)、[3D](../archive/2026-12-19-p3d-self-hosting/proposal.md)。本项按需启动。

应用内工具契约就绪后，外部调用仍需身份、权限收窄、撤销和审计。涉及令牌存储与管理页、MCP 传输层、CLI 和审计记录。

## Goals / Non-Goals

- 目标为实现限定项目和读写范围的令牌签发与撤销、接入 MCP 和 CLI 的发现、查询、创建与局部更新、记录工具调用来源和结果。
- 范围外包括代替用户运行 Agent 作业。

## Decisions

令牌只展示一次并仅存摘要。授权取账户当前角色、项目范围和令牌权限的交集，MCP 与 CLI 调用同一用例。

## Risks / Trade-offs

凭据可能进入日志→客户端从安全输入读取，审计只记录令牌标识和操作结果。

## Verification

- 使用只读令牌写入或撤销后继续读取时，验证写入被拒，撤销后下一次请求失败，明文不出现在日志。
- 通过两种入口访问同一项目再用旧版本修改字段时，验证查询结果一致，旧版本修改报告冲突且不覆盖。
- 同一账户分别经 CLI 和 MCP 进行成功与拒绝操作时，验证审计可按主体、项目、工具和结果追踪，不记录凭据。

## Migration Plan

先备份 SQLite 并记录迁移版本。在空库和上一版本的副本应用增量迁移，核对原有项目、工作项与选项引用，再部署应用。升级失败时停止写入，恢复备份和匹配的应用版本。
