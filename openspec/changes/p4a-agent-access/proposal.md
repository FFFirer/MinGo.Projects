## Why

现有 1F 工具仅提供进程内的项目与字段发现、查询、创建和字段更新。外部调用方还需要受控入口，以及读取详情、协作、编辑、移动和归档等工作项操作。

**4A Agent 与 CLI** · [实施路线图](../../../docs/plan/roadmap.md) · [需求 R12](../../../docs/design/product.md)

前置工作包括[1F](../archive/2026-12-19-p1f-mcp-contract/proposal.md)、[3A](../archive/2026-12-19-p3a-project-access/proposal.md)、[3B](../archive/2026-12-19-p3b-collaboration-history/proposal.md)、[3C](../archive/2026-12-19-p3c-live-updates/proposal.md)、[3D](../archive/2026-12-19-p3d-self-hosting/proposal.md)。本项按需启动。

## What Changes

- 通过 MCP 和 CLI 开放已有工作项用例，复用项目角色、版本检查和协作记录。
- 增加绑定登录账户权限的个人令牌、撤销与调用审计。
- 以接任务到交付的场景检查操作覆盖。调用顺序和业务决策由外部调用方决定。

## Capabilities

### New Capabilities

- `agent-access` — R12 外部工具访问与工作项操作。

### Modified Capabilities

无。保留 1F 五个工具的已有契约。

## Impact

涉及令牌管理、审计存储、工具适配、MCP 和 CLI。工作项模型和业务流程保持不变。Agent 运行与管理均在项目范围外。
