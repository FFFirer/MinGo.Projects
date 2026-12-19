## Why

工具若假定固定状态名称，将无法操作使用不同语言或流程的项目。

**1F MCP 工具契约** · [实施路线图](../../../../docs/plan/roadmap.md) · [需求 R12](../../../../docs/design/product.md)

前置工作包括[1C](../2026-12-19-p1c-field-definitions/proposal.md)、[1E](../2026-12-19-p1e-project-query/proposal.md)。1C 完成后可起草，联测需等待 1E。

## What Changes

- 定义项目和字段发现工具。
- 定义查询、创建和单字段更新工具。
- 映射过期选项和版本冲突错误。

## Capabilities

### New Capabilities

- `mcp-contract` — MCP 工具契约，覆盖R12。

### Modified Capabilities

无。

## Impact

涉及应用层工具适配器、输入输出 Schema、契约测试。本次范围不含公开 MCP 服务与令牌签发。
