# MCP 工具契约使用说明

对应变更 [1F MCP 工具契约](../../openspec/changes/archive/2026-12-19-p1f-mcp-contract/proposal.md)、需求 R12。P1 只交付进程内工具契约与测试样例，不注册公开 MCP 传输；令牌签发、授权、外部调用与扩展工作项工具已在 [4A Agent 与 CLI](../../openspec/changes/archive/2026-12-22-p4a-agent-access/proposal.md) 开放，当前完整接入、权限、审计与 CLI 说明见 [Agent 与 CLI 接入使用说明](agent-access.md)。本文保留 1F 五个工具的兼容契约说明。

## 工具列表

`MinGo.Projects.Mcp.ToolContract` 定义 5 个工具，输入/输出 JSON Schema 由 `JsonSchemaExporter` 生成：

| 工具 | 输入 | 输出 | 说明 |
| --- | --- | --- | --- |
| `list_projects` | `{}` | `{ projects: ProjectDto[] }` | 列出活动项目。 |
| `discover_fields` | `{ projectId }` | `{ fields: FieldDto[], operations: string[] }` | 发现项目字段、选项 ID 与允许操作。 |
| `query_items` | `{ projectId, query: ItemQuery }` | `QueryResult` | 调用统一查询，语义与 HTTP 查询一致。 |
| `create_item` | `{ projectId, title, body? }` | `ItemDto` | 使用项目默认字段值创建任务。 |
| `set_field` | `{ projectId, itemId, fieldId, version, value }` | `ItemDto` | 局部替换单字段值，`value: null` 表示清除可选字段。 |

所有响应统一包装为：

```json
{ "result": { }, "error": null }
```

失败时 `result` 为空，`error` 包含 `code`、`recovery` 与可选 `path`。

## 发现与操作边界

- 不预设英文状态名或固定选项 ID；先调用 `discover_fields`，再使用返回的字段 ID、选项 ID 与当前 `version`。
- 1F 阶段活动项目的 `operations` 为 `["query_items", "create_item", "set_field"]`，归档项目只允许 `["query_items"]`。4A 后同一 `discover_fields` 会按签发账户当前的成员资格、角色与项目状态返回完整可读/可写工具集合；Viewer、降权或归档项目只声明可读操作，详见 [Agent 与 CLI 接入使用说明](agent-access.md)。
- 不同项目的状态字段、选项 ID 相互隔离，发现结果取自各自项目。

## 错误与恢复提示

| 错误码 | `recovery` | 含义与处理 |
| --- | --- | --- |
| `invalid_option`、`field_not_found`、`field_disabled` | `discover_fields` | 选项已移除、字段停用或字段不可写；重新发现字段与选项后重试。 |
| `version_conflict`、`version_required` | `query_items` | 读取版本或工作项已变化；重新查询最新记录，不覆盖已有修改。 |
| 其他校验/输入错误 | `correct_input` | 按 `path` 修正输入。 |

过期选项或旧版本提交不会覆盖数据：失败响应包含可区分的错误码与恢复提示，重新读取后可见先前成功写入保持完整。

## 契约测试

`tests/P1` 通过依赖注入获取 `ToolContract` 并以 JSON 输入调用，不启动网络传输。测试核对 Schema、项目隔离发现、按发现 ID 创建与局部更新、未指定属性保留、错误恢复提示、旧版本不覆盖，以及相同条件经工具与 HTTP API 返回完全一致的查询结果。4A 外部 MCP、CLI、令牌、审计与工作项全操作验证见 [P4A 验证记录](../quality/p4a-verification.md)。
