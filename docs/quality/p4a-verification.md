# P4A 验证与需求覆盖记录

记录日期：2026-12-20，令牌权限模型调整复核：2026-12-21；P5 P0-08/P0-06 迁移后入口复核：2026-12-22（令牌面板与个人设置迁至账户菜单“个人设置 → 个人工具令牌”，旧 `/admin` 入口保留并指向个人设置；系统管理单独位于 `/settings/system/*`）。范围：路线图 P4 工作包 4A（外部访问、工作项操作覆盖、验收），对应需求 R12（外部 Agent 授权范围内的工作项查询、编辑、协作、移动与归档恢复）。

不包含 Agent 账户、运行时、会话、调度、工作流编排或交付模型；只向外开放已有 Workspace 用例。工作项模型、字段/选项、评论/活动与版本规则保持不变。

## 需求覆盖

| 规格要求 / 场景 | 实现 | 验证入口 |
| --- | --- | --- |
| 工具令牌隔离与撤销：绑定签发账户、不设项目与读写范围、明文只展示一次、仅存摘要、撤销即时生效 | `/api/tokens` 浏览器会话签发/列表/撤销；签发请求体仅可选 `name`，响应与列表仅含 `{ id, name, prefix, createdAt, revokedAt }`，无项目或范围字段；`mgt_<id>_<secret>` 明文只在 `POST` 响应出现；`ToolTokens` 仅存 SHA-256 `TokenHash` 与签发账户、名称、签发/撤销时间；`UserEquivalentTokens` 迁移删除 `ProjectId`、`Scope` 列及项目外键；`/mcp` 每次请求按摘要查库并检查 `RevokedAt`；浏览器 `/api/**` 拒绝 Bearer | `tests/P4` 15 组（令牌签发/列表/摘要、DB 明文检查、迁移列检查、撤销+有效 Cookie 不回退、身份隔离） |
| 工具令牌访问浏览器接口被拒 | `/api/**` 发现 Bearer 令牌直接返回 401 `token_not_allowed`，即使携带有效 Cookie | `tests/P4`：个人工具令牌访问成员管理/工作项/令牌接口均 401 |
| 发现和执行共享当前有效权限：签发账户当前的成员资格、角色、归档状态与已开放工具的交集 | `ToolContract` 不再按令牌过滤项目或限制写操作；`list_projects` 返回账户可访问的全部项目，`discover_fields` 按账户当前角色与项目状态返回读/写集合，写操作由 Workspace 角色校验；非成员项目与不存在项目同为 `project_not_found`；`tools/list` 按账户在全部项目中的成员资格与角色决定可见工具 | `tests/P4`：研发/内容双项目；Editor 令牌在两项目均可写；Viewer 账户令牌只读拒写；Editor 在研发项目降为 Viewer 后研发只读而内容仍可写；无成员账户仅见 `list_projects`；成员移除、项目归档；直接写工具均拒绝 |
| 外部工具覆盖现有工作项操作 | 保留 1F 五个工具并补齐 `list_members`、`get_item`、`edit_item`、`move_item`、`list_comments`、`add_comment`、`list_activities`、`archive_item`、`restore_item`，共 14 个 MCP 工具；CLI 通过同一 `/mcp` 提供对应命令 | `tests/P4`：完整工作流与浏览器 API 逐项对照；`tests/P1` 保留 1F 契约并核对 14 个工具 |
| 找任务、发现配置与更新负责人 | `list_projects`、`discover_fields`、`list_members`（返回 `currentUserId`）、`query_items`、`set_field`（User 数组成员校验与去重）；浏览器同项目 API 返回一致负责人集合，未改字段保持 | `tests/P4`：查询目标项、读取成员、加入本人负责人集合、逐字段比对与浏览器回读 |
| 查看与拆分任务 | `get_item`、`list_comments`、`list_activities`、`create_item`、`edit_item`；标题/正文局部修改；`parentId` 省略保持、`null` 解除、ID 同项目关联；自引用/循环/跨项目拒绝且版本不变 | `tests/P4`：局部编辑、父子建链/解绑/再关联、环/自引用/跨项目拒绝、失败不改数据 |
| 交付说明与状态变更独立操作 | `add_comment` 普通评论；随后状态 `set_field` 冲突时评论保留；`move_item` 复用看板 Rank 规则 | `tests/P4`：评论后旧版本状态更新 412 保留评论；新版本更新状态；评论/状态分别可查且浏览器可见 |
| 项目未配置负责人或评审选项 | 工具只返回项目实际字段；评论只产生 `comment.added` 活动，不创建负责人/状态/流程记录 | `tests/P4`：内容项目仅状态字段；评论后字段/值/活动核对 |
| 归档与恢复 | `archive_item` / `restore_item`；归档范围查询、原编号/字段/评论/活动保留；归档项拒绝编辑/评论；归档项目只读 | `tests/P4`：归档查询、归档限制、恢复后编号/值/评论/活动比对 |
| 跨客户端并发更新与失效选项 | 工具沿用 `version` 与 ETag；冲突返回 `version_conflict` recovery `query_items`；过期选项返回 `invalid_option` recovery `discover_fields`；CLI 非零退出码并输出对应错误码 | `tests/P4`：MCP 旧版本/失效选项/看板过期邻居；CLI 旧版本冲突、失效选项、Viewer 拒写、撤销令牌 |
| 工具访问审计与脱敏 | `ToolInvocations` 记录 `UserId`、`TokenId`、`ProjectId`（本次调用实际访问的项目，由调用参数推导，无项目参数时为空）、`Tool`、`Source`（`X-Mingo-Source`）、`Result`/`Success`、时间；成功/拒绝/冲突/撤销尝试均入审计；审计与日志无令牌明文、无完整业务参数；日志输出 `tool_audit` 摘要 | `tests/P4`：MCP 与 CLI 成功/拒绝/冲突/撤销行核对；DB 全字段与日志捕获扫描不含令牌/评论正文/标题正文 |
| 迁移、备份与恢复 | 增量迁移 `20261220083330_P4AgentAccess` 新增 `ToolTokens`、`ToolInvocations` 及索引；`20261221092716_UserEquivalentTokens` 删除 `ToolTokens.ProjectId`、`ToolTokens.Scope` 列与项目外键，既有令牌保留并成为账户级令牌；空库与旧库升级保留原项目/字段/工作项/评论；备份/恢复到隔离库后令牌、审计、工作项与协作历史可用 | `tests/P4`：旧库/空库迁移与令牌列检查；`--backup` 后撤销、`--restore` 到隔离目录启动，原令牌可读且审计/评论保留 |

## 自动化验证结果

在仓库根目录执行：

```powershell
dotnet run --project tests/P4
```

```text
PASS 4A migration: old and empty database upgrade adds token/audit storage and preserves data
PASS 1.1/1.2 account-scoped token issue, one-time plaintext, digest-only storage, revoke-ready management, browser isolation
PASS 1.2 real MCP Streamable HTTP protocol, bearer-only auth, tool discovery and error handling
PASS 1.2 discovery/execution mirror the account: all member projects visible, role decides read/write, non-member equal to missing
PASS 2.1/3.1 find task and update owners with browser parity
PASS 2.1/2.2/3.1 detail, comments/activities, child creation, partial title/body/parent edits and cycle/cross-project rejection
PASS 2.2/3.2 independent delivery comment and status update; later conflict preserves comment
PASS 2.2/3.1 board move ordering, stale neighbors, removed option hint and old-version conflict preservation
PASS 3.1 project without owners/review config, archived project read-only discovery and write rejection
PASS 2.2/3.1 archive and restore preserve identity, fields, comments and activity history
PASS 2.3 CLI uses MCP, reads token via stdin/env/file without argv, emits JSON and non-zero codes for conflict/option/permission errors
PASS 1.2 role downgrade and member removal revalidated on every discovery/execution
PASS 1.3 audit records actor, token, targeted project, tool, source and result; logs/audit redact credentials and full payloads
PASS 1.1/1.2 revoked token rejects next MCP/CLI call even with valid cookie and is audited without fallback
PASS 1.1 backup/restore preserves active tokens, audit rows, work items and collaboration history
PASS 4A Agent access verification complete (15 groups)
```

回归与相关检查：

```powershell
dotnet run --project tests/P1
dotnet run --project tests/P2
dotnet run --project tests/P3
node tests/e2e/run.mjs
pnpm --dir web build
./tests/smoke.ps1
openspec validate --all --strict
openspec validate --changes --strict
```

```text
tests/P1 -> PASS 1A–1F
tests/P2 -> PASS 2A / 2D
tests/P3 -> PASS 3A–3D
tests/e2e/run.mjs ->
  PASS sidebar, project modal, custom status and layout persistence
  PASS 2A view repair, query pause, cross-project isolation
  PASS 4A issue, dismiss, reopen and revoke a personal token (user-equivalent)
  PASS 2B quick add, Escape cancel, number validation, columns, safe Markdown, focus/scroll
  PASS 2C unified query, save/reset/share, view copy, stale response isolation
  PASS 2D optional/unset columns, atomic conflict rollback, keyboard moves, explicit sort lock
  PASS 2E dual-project fixture, table/board parity, narrow reset and keyboard focus
  PASS 3A-3C login UI, comments/activity, conflict panel, SSE live sync, offline draft, member removal
pnpm --dir web build -> tsc --noEmit && vite build 成功
./tests/smoke.ps1 -> PASS
openspec validate --all --strict -> 19 passed, 0 failed
openspec validate --changes --strict -> 4 passed, 0 failed
```

## 测试证据要点

- **迁移/恢复**：从 `AccountAdministration` 旧库升级后原 `Items`/`Comments`/`Fields` 数量保持，`P4AgentAccess` 与 `UserEquivalentTokens` 迁移记录存在，`ToolTokens` 保留 `UserId` 且不再含 `ProjectId`/`Scope` 列；空库迁移同样包含 `P4AgentAccess`。备份后撤销 Editor 令牌，另一同账户令牌仍可用；再恢复到隔离目录启动，备份中的原令牌仍可调用 `list_projects`/`get_item`，浏览器可读回交付评论，4 个令牌与全部审计行保留。
- **令牌**：签发请求只需账户会话，请求体可省略或仅含 `name`；`Editor` 令牌的签发、列表与数据库均不含 `scope`/`projectId`/`projectName`，默认名称“个人工具令牌”；签发响应含一次性明文，后续 `GET /api/tokens` 与 JSON 序列化不含明文/摘要；数据库仅存 SHA-256 摘要，SQL 检查明文未落入 `ToolTokens`。任何已登录账户均可签发（含无项目成员资格的 `outsider`）。撤销后有效 Cookie 参与同一 MCP 请求仍返回 401 `token_revoked`；CLI 使用已撤销令牌亦返回非零与 `token_revoked`。
- **认证隔离**：仅 Cookie 访问 `/mcp` 401；未知令牌 401；Bearer 工具令牌携带有效 Cookie 访问 `/api/projects/{id}/members` 或 `/api/tokens` 返回 401 `token_not_allowed`；浏览器跨域 `Origin` 请求返回 403 `invalid_origin`。MCP 初始化、`notifications/initialized` 202、`ping`、`tools/list` 14 个工具（Viewer 账户令牌仅可见 7 个，无成员账户令牌仅可见 `list_projects`）及输入/输出 Schema、JSON-RPC 解析/方法/参数错误、协议版本头、GET 405 均验证。
- **账户等同权限**：Editor 令牌的 `list_projects` 同时包含研发与内容两个项目，内容项目 `discover_fields` 声明可写操作；Editor 在研发项目降为 Viewer 后，研发发现退回 5 个只读操作且创建/评论 `forbidden`，但读取仍可，内容项目仍保持可写；Viewer 令牌发现 5 个只读操作、读取正常而写工具 `forbidden`；无成员账户的 `list_projects` 为空且访问任意项目与不存在项目返回完全相同的 `project_not_found`；移除成员后项目列表为空且直接查询/发现返回 `project_not_found`；归档项目发现只读、写入 `project_archived`。
- **操作覆盖**：负责人更新后浏览器和工具返回同一负责人集合并保留优先级/备注；正文/标题局部编辑保留其余属性；父项跨项目/自引用/环拒绝且版本不变；评论/活动读取与普通追加一致；失效选项提示 `discover_fields`；旧版本编辑/状态/移动冲突提示 `query_items` 且不覆盖；看板移动及 `afterId` 排序与浏览器分组结果一致；归档恢复保留编号、字段、评论与活动；内容项目无负责人字段时评论不产生额外字段/值/活动。
- **CLI**：`--help` 列出全部工具；stdin 管道令牌、`MINGO_TOKEN` 环境变量、`--token-file` 三种非交互方式均成功且不回显令牌；`--json` 输出 `{result,error}`；旧版本冲突、失效选项、Viewer 拒写分别以非零退出码返回 `version_conflict`、`invalid_option`、`forbidden`，并在冲突后保留服务器数据；所有调用带声明来源（`mingo-cli`/`cli-p4`）进入审计。
- **审计脱敏**：`ToolInvocations` 可按主体、令牌、项目、工具、来源、结果筛选出成功、权限拒绝、版本冲突、失效选项、父子环、令牌撤销等记录；`ProjectId` 为调用实际访问的项目（含内容项目与实际目标），无项目参数时为空；扫描全部审计字符串与测试捕获日志，均不含令牌明文、评论正文、标题/正文业务标记；日志包含 `tool_audit` 摘要行及声明来源。
- **前端**：签发表单位于账户菜单“个人设置 → 个人工具令牌”区域（P0-08 迁移前为“后台管理”），仅填写名称，不再提供所属项目或令牌范围选择；`tsc --noEmit && vite build` 成功；`tests/e2e` 覆盖无项目/范围选择器、签发、关闭后明文不再显示、重新打开、账户切换清理敏感状态及撤销，并回归既有 P2/P3 浏览器流程（P0-19 已将旧冲突面板替换为保留输入与确认重新加载，见 P5 验证记录）。

## 已知边界

- 本机验证未执行真实 HTTPS 反向代理与外部 Agent 运行时；按非目标要求不实现 Agent 运行、调度或工作流。生产部署需由反向代理终止 TLS 并暴露 `/mcp` 与同源页面。
- 交互式终端隐藏回显读取令牌已实现，但自动化测试在非 TTY 环境运行，实际覆盖了管道 stdin、`MINGO_TOKEN`、`--token-file` 与拒绝命令行令牌的方式；Playwright 已验证个人设置中的令牌签发、隐藏明文、重新打开、账户切换清理及撤销。
- 令牌权限等同于签发账户自身权限且不再收窄项目或读写范围，签发时应确认账户当前权限即调用方所需上限。
- 未执行 git 提交、制品发布或远端部署；验证使用临时 SQLite 数据库与隔离备份目录，测试结束清理。
