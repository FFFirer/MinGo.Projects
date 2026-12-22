# Agent 与 CLI 接入使用说明

对应变更 [4A Agent 与 CLI](../../openspec/changes/archive/2026-12-22-p4a-agent-access/proposal.md)、需求 R12。P4A 把已有 Workspace 工作项操作开放给受控的外部调用方，提供继承签发账户权限的个人工具令牌、真实 MCP Streamable HTTP 入口、CLI 与调用审计。

Agent 在何处运行、如何选择下一步、如何执行或判断交付均由外部决定。本仓库不包含 Agent 账户、运行时、会话、调度、工作流编排或交付模型；所有工具只调用现有工作项用例，权限、版本、活动与实时通知语义与浏览器 API 一致。

## 工具令牌

令牌通过浏览器登录会话管理，入口为 `/api/v1/tokens`。浏览器接口只接受 Cookie 会话；携带 `Authorization: Bearer ...` 访问任何 `/api/v1/**` 都会被拒绝（401 `token_not_allowed`）。`/mcp` 只接受工具令牌，不读取 Cookie，撤销后不会回退到 Cookie 身份。

| 方法与路径 | 说明 |
| --- | --- |
| `GET /api/v1/tokens` | 列出当前账户的个人工具令牌（含已撤销），每项为 `{ id, name, prefix, createdAt, revokedAt }`。无查询参数，无项目或范围字段，也不返回明文或摘要。 |
| `POST /api/v1/tokens` | 请求体 `{ "name": "可选名称" }`（名称可省略）。返回 `201` 与 `{ id, name, prefix, createdAt, token }`，其中 `token` 明文只在本次响应出现。 |
| `DELETE /api/v1/tokens/{id}` | 撤销当前账户的令牌；重复撤销保持幂等。返回 `{ id, name, prefix, createdAt, revokedAt }`。 |

任何已登录账户都可签发个人令牌。令牌绑定签发账户，不携带项目或范围限定，其有效权限等同于签发账户自身的当前权限，并在每次调用时按账户当前的成员资格、角色与项目状态重新判定：账户是成员的项目都可读；账户为活跃项目 Owner 或 Editor 时可写；项目归档后仍可读取，但写入会被拒绝。账户属于多个项目时，同一个令牌可到达全部这些项目；仅 Viewer 账户的令牌只能读取。成员被移除或角色降低后，下一次调用立即生效。

令牌明文格式为 `mgt_<令牌 ID>_<随机密钥>`，响应中的 `prefix` 仅显示 `mgt_` 加令牌 ID 前缀。持久化只保存明文的 SHA-256 摘要（`ToolTokens.TokenHash`）与令牌 ID、账户、名称、签发与撤销时间；不保存项目或范围，数据库中不存在可用明文。浏览器账户头像菜单中的“个人设置 → 个人工具令牌”（`/settings/personal/tokens`）提供签发、一次性明文展示和撤销，签发表单不再选择项目或范围；旧 `/admin` 入口指向个人设置，系统管理单独位于 `/settings/system/*` 并仅对全局管理员可访问。切换账户会清理一次性明文与令牌列表状态。

## MCP Streamable HTTP

入口为同一服务上的 `POST /mcp`（开发环境如 `http://127.0.0.1:5088/mcp`，生产环境通过 HTTPS 反向代理暴露）。CLI 仅对本机回环地址允许 HTTP，拒绝重定向。请求如携带 Origin，须与服务端看到的协议和主机一致，否则返回 403。

请求头：

- `Authorization: Bearer <工具令牌>`：必需；只认证令牌，忽略 Cookie。
- `Content-Type: application/json`。
- `Accept: application/json, text/event-stream`：建议携带；本服务返回 `application/json` 单响应。
- `X-Mingo-Source: <来源标签>`：可选，声明调用来源并写入审计（省略时为 `unspecified`，CLI 默认为 `mingo-cli`）。仅用于排查。
- `MCP-Protocol-Version`：支持的协议版本为 `2025-11-25`、`2025-06-18`、`2025-03-26`、`2024-11-05`；未知版本返回 400。

协议行为：

- `initialize` 返回 `protocolVersion`、`capabilities.tools` 与 `serverInfo`；`notifications/initialized` 返回 `202` 空响应；`ping` 返回 `{}`。
- `tools/list` 按当前账户在全部项目中的成员资格与角色返回工具：`list_projects` 始终可见；账户是至少一个项目的成员时再可见 `discover_fields` 与 5 个只读操作（连同 `list_projects` 共 7 个）；账户在至少一个活跃项目中为 Owner 或 Editor 时可见全部 14 个工具（含写操作）；被移出所有项目后仅保留 `list_projects`。每个工具含 `description`、`inputSchema` 与 `outputSchema`。
- `tools/call` 的 `params` 为 `{ "name": "<工具名>", "arguments": { ... } }`。成功与业务失败都在 MCP `result` 中返回：`content[0].text` 是 `{ "result": ..., "error": ... }` 的 JSON，`structuredContent` 是同一对象，业务失败时 `isError: true`。未知工具或参数结构错误使用 JSON-RPC 错误 `-32602`。
- 支持 JSON-RPC batch（每个请求独立处理；全为通知时返回 `202`）。
- `GET /mcp`、`DELETE /mcp`、`PUT /mcp`、`PATCH /mcp` 返回 `405 method_not_allowed`（无服务器推送会话）。
- 缺少或未知令牌返回 `401 { "code": "unauthorized" }`；已撤销令牌返回 `401 { "code": "token_revoked" }`，均带 `WWW-Authenticate: Bearer`。

### 初始化示例

```powershell
$url = "http://127.0.0.1:5088/mcp"
$headers = @{
    Authorization = "Bearer $env:MINGO_TOKEN"
    "X-Mingo-Source" = "manual-check"
    Accept = "application/json, text/event-stream"
}
$init = @{
    jsonrpc = "2.0"; id = 1; method = "initialize"
    params = @{
        protocolVersion = "2025-06-18"; capabilities = @{}
        clientInfo = @{ name = "manual"; version = "1.0" }
    }
} | ConvertTo-Json -Depth 8
Invoke-RestMethod $url -Method Post -Headers $headers -RequestBody $init -ContentType "application/json"
```

后续 `tools/call` 只需发送 `Authorization`、可选 `X-Mingo-Source`、`MCP-Protocol-Version` 与 JSON-RPC 请求体。

### 工具清单

所有工具沿用统一响应包装：

```json
{ "result": {}, "error": null }
```

失败时 `result` 为空，`error` 包含 `code`、`recovery` 与可选 `path`。`version` 为工作项当前版本（等价于浏览器 `If-Match` 的版本值）。

| 工具 | 输入 | 输出与行为 |
| --- | --- | --- |
| `list_projects` | `{}` | `{ projects }`：当前账户仍为成员且未归档的项目，与浏览器项目列表一致。 |
| `discover_fields` | `{ projectId }` | `{ fields, operations }`：项目字段、选项与当前有效操作；同时校验当前账户的成员资格、角色与项目归档状态。 |
| `list_members` | `{ projectId }` | `{ members, currentUserId }`：成员及当前账户 ID，供填写 User 字段。 |
| `query_items` | `{ projectId, query: ItemQuery }` | `QueryResult`：搜索、筛选、排序、分组、归档范围与游标分页，与浏览器 `POST .../items/query` 一致。 |
| `get_item` | `{ projectId, itemId }` | `ItemDto`：正文、字段值、父项与版本。 |
| `create_item` | `{ projectId, title, body? }` | `ItemDto`：使用项目默认字段值创建。 |
| `edit_item` | `{ projectId, itemId, version, title?, body?, parentId? }` | `ItemDto`：局部修改；省略 `parentId` 保持原父项，`null` 解除，ID 指定同项目父项；自引用、跨项目与循环被拒绝。 |
| `set_field` | `{ projectId, itemId, fieldId, version, value }` | `ItemDto`：设置字段；`value: null` 清除可选字段；状态不能清除（`status_required`）；User 数组去重并校验成员。 |
| `move_item` | `{ projectId, itemId, fieldId, version, choiceId?, afterId?, beforeId? }` | `ItemDto`：按看板单选字段规则移动并计算 Rank；失效邻居返回 `stale_neighbors`。 |
| `list_comments` | `{ projectId, itemId }` | `CommentDto[]`。 |
| `add_comment` | `{ projectId, itemId, body }` | `CommentDto`：追加普通评论并记录 `comment.added` 活动；不推断负责人、状态或流程。 |
| `list_activities` | `{ projectId, itemId }` | `ActivityDto[]`：变更历史倒序。 |
| `archive_item` | `{ projectId, itemId, version }` | `ItemDto`：归档并保留编号、字段、评论与历史。 |
| `restore_item` | `{ projectId, itemId, version }` | `ItemDto`：恢复归档工作项。 |

`discover_fields.operations` 按有效权限返回：

- 可读集合：`query_items`、`get_item`、`list_members`、`list_comments`、`list_activities`。
- 可写集合：可读集合并追加 `create_item`、`edit_item`、`set_field`、`move_item`、`add_comment`、`archive_item`、`restore_item`。

当前账户在该项目的角色为 Viewer、或项目已归档时只返回可读集合；直接调用写工具分别返回 `forbidden`（403 语义）或 `project_archived`（409 语义）。权限在每次调用时按账户当前成员资格与角色判定，不存在独立的令牌权限范围；仅 Viewer 账户的令牌只能读取。成员被移除后，项目列表不再包含该项目，直接访问项目资源返回与不存在项目相同的 `project_not_found`。

### 错误与恢复提示

| 错误码 | `recovery` | 含义 |
| --- | --- | --- |
| `invalid_option`、`field_not_found`、`field_disabled`、`invalid_field`、`invalid_group_field` | `discover_fields` | 选项已移除、字段停用或字段不可写；重新发现再提交。 |
| `version_conflict`、`version_required`、`stale_neighbors` | `query_items` | 工作项或看板顺序已变化；重新读取最新版本，不覆盖已有修改。 |
| 其他校验、权限、归档或输入错误 | `correct_input` | 按 `code` / `path` 修正；例如 `forbidden`、`project_not_found`、`project_archived`、`item_archived`、`status_required`、`parent_cycle`。 |

评论与工作项修改是独立调用：评论成功后若后续状态更新因旧版本冲突，已发布评论仍保留。评论、创建等调用超时后应先查询核实再重试，避免重复写入。缺少负责人字段或评审选项时，调用方仍可查询与评论；系统不会自动创建字段或流程记录。

## CLI

CLI 位于 `cli/mingo.mjs`，复用同一 `/mcp` 入口（先初始化 MCP，再调用 `tools/call`），不直接访问应用内部接口。

```powershell
node cli/mingo.mjs --help
node cli/mingo.mjs list_projects --url http://127.0.0.1:5088 --json
```

### 令牌安全输入

CLI 不接受命令行参数中的令牌，避免出现在进程列表与 shell 历史中。按以下顺序读取：

1. `--token-file <path>` 读取文件；
2. `MINGO_TOKEN` 环境变量（自动化场景）；
3. 终端交互时隐藏回显提示输入；
4. 非交互管道时可从 stdin 首行提供令牌，例如 `Get-Content token.txt | node cli/mingo.mjs list_projects --json`。

令牌只写入请求头，不输出到 stdout/stderr。需要 `--input -` 从 stdin 读取参数 JSON 时，令牌须通过 `--token-file` 或 `MINGO_TOKEN` 提供。

### 命令与示例

命令名与 MCP 工具名一致：`list_projects`、`discover_fields`、`list_members`、`query_items`、`get_item`、`create_item`、`edit_item`、`set_field`、`move_item`、`list_comments`、`add_comment`、`list_activities`、`archive_item`、`restore_item`。

通用选项：`--url <base-or-/mcp>`（默认 `MINGO_URL` 或 `http://127.0.0.1:5088`）、`--json`（输出 `{result,error}` 包装）、`--source <label>`（审计来源，默认 `mingo-cli`）、`--input <json>` / `--input-file <path>`（完整参数对象）。常用工作项参数见 `--help`：`--project`、`--item`、`--field`、`--version`、`--title`、`--body`、`--value`、`--query`、`--search`、`--archived`、`--limit`、`--cursor`、`--sort-by`、`--descending`、`--group-by`、`--choice`、`--after`、`--before`、`--parent`。

```powershell
# 发现配置、成员与当前账户
node cli/mingo.mjs discover_fields --project $project --json
node cli/mingo.mjs list_members --project $project --json

# 查找任务并读取详情、评论与活动
node cli/mingo.mjs query_items --project $project --query '{"search":"导出"}' --json
node cli/mingo.mjs get_item --project $project --item $item --json
node cli/mingo.mjs list_comments --project $project --item $item --json
node cli/mingo.mjs list_activities --project $project --item $item --json

# 将当前账户加入负责人集合并提交完整值（值使用 JSON，且需当前版本）
node cli/mingo.mjs set_field --project $project --item $item --field $owners --version 3 --value '["<currentUserId>","<otherUserId>"]' --json

# 创建与局部编辑（父项：省略保持不变，null 解除）
node cli/mingo.mjs create_item --project $project --title "拆分任务" --body "说明" --json
node cli/mingo.mjs edit_item --project $project --item $child --version 1 --title "更新标题" --body "更新正文" --parent $item --json

# 执行交付说明与独立状态更新；评论使用普通评论
node cli/mingo.mjs add_comment --project $project --item $item --body "成果：https://example.org/report" --json
node cli/mingo.mjs move_item --project $project --item $item --field $status --version 4 --choice $reviewChoice --json

# 归档、按归档范围查询、恢复
node cli/mingo.mjs archive_item --project $project --item $item --version 5 --json
node cli/mingo.mjs query_items --project $project --query '{"archived":true,"search":"拆分任务"}' --json
node cli/mingo.mjs restore_item --project $project --item $item --version 6 --json
```

`--value` 优先按 JSON 解析（`null`、数字、布尔、数组、带引号字符串），解析失败则按普通字符串提交；`--parent null` / `--choice null` 表示显式解绑或未设置列。复杂条件可直接使用 `--input '{"projectId":"...","query":{...}}'`。

`--json` 在成功与失败时都输出 `{ "result": ..., "error": ... }`（传输/认证错误也输出同结构错误包装）；默认模式把结果 JSON 写到 stdout，把错误写到 stderr。退出码：`0` 成功；`1` 工具业务错误、认证/网络错误；`2` 参数或用法错误。错误包装包含对应错误码，例如 `version_conflict`、`invalid_option`、`forbidden`、`token_revoked`。

## 调用审计与日志

外部工具调用记录在 `ToolInvocations` 表：`Id`、`UserId`、`TokenId`、`ProjectId`（本次调用实际访问的项目，由调用参数推导，无项目参数时为空）、`Tool`、`Source`、`Result`（`ok` 或错误码）、`Success`、`CreatedAt`。成功、权限拒绝、版本冲突、失效选项与已撤销令牌尝试都会留下可追踪记录；MCP 的 `initialize`/`tools/list` 本身不属于工作项工具调用，不产生业务审计行。

- `Source` 来自 `X-Mingo-Source`（CLI 默认 `mingo-cli`），仅用于排查。
- 审计和日志只含主体/令牌/项目标识、工具名、声明来源、结果与时间；不记录令牌明文、摘要、请求头凭据、完整业务参数、评论正文、标题或正文内容。
- 审计摘要同时写入应用日志，格式为 `tool_audit user=... token=... project=... tool=... source=... result=...`，可检索而不会泄露凭据或业务内容。

排查示例（SQLite）：

```sql
SELECT CreatedAt, UserId, TokenId, ProjectId, Tool, Source, Result, Success
FROM ToolInvocations
WHERE ProjectId = '<projectId>'
ORDER BY CreatedAt DESC
LIMIT 50;
```

## 迁移、备份与恢复

`P4AgentAccess` 迁移只新增 `ToolTokens` 与 `ToolInvocations` 表及索引，不修改已有工作项、字段、评论与活动结构。后续 `UserEquivalentTokens` 迁移删除 `ToolTokens.ProjectId` 与 `ToolTokens.Scope` 列及项目外键：已有令牌保持有效，成为等同于签发账户自身权限的账户级令牌，不再绑定项目或范围。

```powershell
# 先备份，再在副本验证迁移；生产使用独立迁移步骤
dotnet Projects.dll --migrate
dotnet Projects.dll --backup /data/projects.db /data/backups/before-p4a.db
dotnet Projects.dll --restore /data/backups/before-p4a.db /restore/projects.db
```

升级流程：停止写入 → 备份 SQLite → 运行 `--migrate` → 启动应用并核对 `/health` → 验证项目、字段、工作项、评论、令牌与审计；失败时停止应用，恢复备份与匹配版本。持久化 Data Protection 密钥（`Auth:KeysPath`）以保留已有浏览器会话。测试使用临时数据库副本验证空库、旧库升级、备份恢复后令牌仍可用、审计与协作历史保留。

## 安全边界

- 令牌是个人凭据：仅在签发时展示一次明文；撤销立即生效；泄露或不再使用时及时撤销并重新签发。
- 生产环境请通过 HTTPS 反向代理提供服务；不要把令牌放进 URL、命令行参数或日志。
- 令牌继承签发账户的当前权限，可访问该账户所属的全部项目，并在其 Owner 或 Editor 的活跃项目中可写；因此须将其视同账户本人的凭据：仅在账户自身权限就是预期上限时签发，泄露或不再使用时及时撤销。
- 本功能不创建 Agent 任务、不执行代码、不保存对话历史，也不改变外部运行结果与工作项状态的映射规则。
