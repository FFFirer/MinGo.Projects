# P1 提案 1B–1F 实现与测试核验记录

归档状态：五项提案已归档至 `openspec/changes/archive/2026-12-19-p1{b,c,d,e,f}-*`，任务均已完成。本次补充核验已验收，记录通过提案索引及 P1 验证记录收录；保留原归档目录和交付历史。

## 协调者独立验收

2026-12-22，Codex 审查了 Flash 交付的全部源码和测试差异，并对照五项现行规格核对实现及场景覆盖。独立执行 `dotnet run --project tests/P1 -c Release`，1A–1F 全部 PASS，退出码 0；执行 `openspec validate --all --strict`，57 passed、0 failed，退出码 0；`git diff --check` 无错误。P2–P4 结果来自执行代理的回归记录，协调者未重复执行。验收结论：1B–1F 通过；本次修复多选清空与空值查询语义缺口，未提交或推送。

本次执行命令显式指定 `opencode2 run --model opencode-go/deepseek-v4.1-flash`，运行输出确认 `orchestrator · deepseek-v4.1-flash`。

记录日期：2026-12-22。核验范围：已归档提案 1B 工作项生命周期、1C 字段定义、1D 类型化字段读写、1E 统一查询、1F MCP 工具契约，以及对应现行规格、归档规格、设计、任务和 `docs/quality/p1-verification.md`。使用当前指定模型直接核验，未派生其他代理；只做 Release 构建与测试；未触碰正在监听的 5088 用户开发服务器；未提交或推送。

## 结论

1B–1F 的已勾选任务均有对应实现和自动化测试，未重复实施已完成功能。核验中发现并修复 1D/1E 的一个真实清空语义缺陷：

- `server/Application/Fields.cs` 的 `SetValue` 对 `MultiSelect` 空数组会先创建 `FieldValue` 行却留下空行，读取时该字段仍以 `[]` 出现，且 `isEmpty` 按行存在判定为“非空”。
- 同时发现修复该点时会影响 `server/Application/Query.cs` 的查询条件校验：条件校验同样调用 `SetValue`，修复后空多选值不再产生示例 `FieldValue` 行，原 `sample.Values.Single()` 会抛异常。

已先加入可复现回归测试并确认失败，再完成修复。最终 P1–P4 Release 回归全部通过，无阻塞项。

## 修改内容

| 文件 | 修改 | 目的 |
| --- | --- | --- |
| `tests/P1/Program.cs` | 新增多选空数组清空、`isEmpty`、空多选条件校验、历史遗留空 `FieldValue` 行、`any` 操作符回归断言；补充 1B 并发 Rank/恢复后默认列表、1C 拒绝默认值后配置不变、重命名后停用状态被拒及既有值引用保留等断言 | 先复现缺陷，并补齐规格场景的直接断言 |
| `server/Application/Fields.cs` | `MultiSelect` 空数组时移除该字段的 `FieldValue` 行；新增 `HasValue`，区分真实值与非空/空行 | 恢复“空数组即清空可选字段”的统一语义，与 User 空数组一致；同时让历史遗留空行不再被当作有值 |
| `server/Application/Query.cs` | `isEmpty` 按字段类型判断真实值而非仅判断行存在；多选 `any`/`all` 对空数组仍返回 `empty_selection`；`SetValue` 后无行时对不支持的操作返回 `invalid_operator` | 保证清空语义、历史遗留空行兼容，以及查询校验调用 `SetValue` 后不再因空行缺失而崩溃 |
| `server/Application/Items.cs` | `Map` 及写入活动比较使用 `HasValue` 过滤语义空值行 | 延续“未设置字段不出现在 `values` 中”，避免旧库空行泄露为空数组 |

核验开始时的仓库基线为 `276dac9 fix(board): remove drag and within-column reorder controls`；本次工作区仅修改上述 4 个源码/测试文件并新增本记录，未改动无关文件。

## 需求、实现与测试对应

### 1B 工作项生命周期

| 任务/规格场景 | 实现位置（核验结果） | 测试对应（`tests/P1/Program.cs`，Release 通过） |
| --- | --- | --- |
| 1.1 回填项目内编号和 Rank、并发分配；场景“同一项目并发创建两条工作项，编号不同，归档后不复用” | `server/Migrations/20261218163416_DataCore.cs` 回填 `Number`/`Rank` 并创建唯一索引；`server/Infrastructure/ProjectsDb.cs` 唯一索引 `(ProjectId, Number)`；`server/Application/Items.cs::CreateItem` 在事务内取最大编号并生成 Rank；`Projects.cs::Write` 事务串行化 | 1A 迁移旧项断言回填编号 1/2 且 Rank 不同；1B 并发创建两条工作项断言编号和 Rank 均不同；归档第一条后新建第三条编号为 3，验证编号不复用 |
| 1.2 正文、详情和局部 PATCH；场景“携带当前 ETag 仅修改标题，正文、字段及 Rank 不变，返回新版本” | `Items.cs::Map`/`GetItem`/`EditItem`/`Update`；`Program.cs` 的 `PATCH /api/projects/{projectId}/items/{id}` 与 ETag 响应头 | 1B 创建含正文工作项，携带版本 1 PATCH 标题，断言 `body`、字段值、`rank` 不变且 `version=2`、响应 ETag 一致 |
| 1.3 系统属性和字段写入统一版本校验；场景“另一客户端提交后使用旧版本更新状态，返回 412，保留先提交内容” | `Items.cs::Update` 对所有系统属性和字段写入统一校验 `If-Match` 与 `Version`；缺失返回 428，过期返回 412 | 1B 无 `If-Match` PATCH 返回 428；先提交标题更新后以版本 1 写状态字段返回 412，随后 GET 与已提交快照深度一致 |
| 1.4 归档及恢复；场景“归档后恢复，默认列表先隐藏再显示，编号和关联数据相同” | `Items.cs::ArchiveItem` 与 `Program.cs` 归档/恢复路由；归档项仍可读取与恢复 | 1B 归档后默认列表少一项，恢复后编号与字段值与原记录一致，且默认列表重新出现该记录 |
| 2.5 空库/上一版本迁移、引用完整性与恢复演练 | `20261218163416_DataCore.cs` 增量迁移；应用启动 Development 自动迁移空库；备份文件恢复 | 1A 从 `Initial` 迁移含旧工作项和字段值的库并核对数量；复制备份回滚后核对已应用迁移数和旧数据 |
| 2.6 文档与记录 | `docs/guides/work-item-lifecycle.md`、`docs/quality/p1-verification.md` 已有覆盖说明 | 本记录补充逐项核验与 Release 实际结果 |

### 1C 字段定义

| 任务/规格场景 | 实现位置（核验结果） | 测试对应（Release 通过） |
| --- | --- | --- |
| 1.1 定义增改、排序和默认值校验；场景“新增优先级并把默认值指向其他项目的选项，拒绝保存，原配置保持不变” | `Fields.cs::AddField`/`EditField`/`Default` 按类型校验默认值，选项必须属于同项目同字段；事务失败不提交 | 1C 新增优先级后用外部项目选项作默认值返回 400，随后 GET 字段确认 `defaultValue` 仍为空；字段停用与默认值/排序路径均有字段接口覆盖 |
| 1.2 保留唯一必需状态、重命名、停用普通字段；场景“重命名状态选项后尝试停用状态字段，既有值显示新名称，停用被拒绝，普通停用字段不可再写” | `AddField` 按大小写不敏感键拒绝重复 `status`；`EditField` 拒绝停用 `status`；`EditChoice` 重命名保留选项 ID；`Items.Set` 拒绝停用字段写入 | 1C 停用状态返回 400，重命名状态选项后再次停用仍返回 400，字段返回新名称且工作项既有值仍引用同一选项 ID；停用普通字段后写入返回 400 |
| 1.3 选项影响预览与原子替换；场景“在用选项映射到同字段有效选项但替换中途失败，引用、默认值和选项定义全部回滚” | `Fields.cs::Impact` 统计受影响工作项和默认值引用；`RemoveChoice` 要求替代项并在单事务中更新引用、去重、递增版本、移除选项 | 1C `impact` 计数为 3；无替代项删除返回 409；数据库触发器模拟中途删除失败返回 500 后，工作项快照不变、选项仍存在且仍为默认值；带替代项删除后默认值和引用更新 |
| 2.4 迁移与恢复演练 | 同 1A 的迁移/备份恢复路径，1C 字段与选项表随迁移创建/升级 | 1A/1C 测试覆盖旧库升级后默认值回填、字段和选项可用，以及恢复路径 |
| 2.5 文档与记录 | `docs/guides/field-definitions.md`、`docs/quality/p1-verification.md` | 本记录补充 |

### 1D 类型化字段读写

| 任务/规格场景 | 实现位置（核验结果） | 测试对应（Release 通过） |
| --- | --- | --- |
| 1.1 文本、数字、日期、布尔、HTTP(S) 链接读写；场景“零、false、有效日期、文本、HTTPS 地址按原类型返回，非法日期和非 HTTP(S) 被拒” | `Fields.cs::SetValue` 按类型写入标量与校验：Number 有限数、Boolean 布尔、Date 严格 `yyyy-MM-dd`、Text 字符串、URL 仅绝对 http/https | 1D 写入 `0`、`false`、日期、文本和 HTTPS 后批量 GET 按原类型回读；非法日期 `2026-02-29` 与 `javascript:` 链接均返回 400 |
| 1.2 单选、多选替换与项目隔离；场景“多选含重复项和外部项目选项，整次拒绝且不改版本，移除非法项后重复值只存一次” | `Fields.cs::ReadOption` 仅在当前字段选项内查找；`SetValue` 多选用 HashSet 去重并整体校验后替换；`Items.Set` 版本与事务保护 | 1D 多选含重复和外部选项返回 400，后续仍可按原版本成功写入，证明版本未变；合法多选重复值落库后回读只保留 2 个唯一选项 |
| 1.3 清除可选字段并保护必填值；场景“清除值为 false 的字段并尝试清除状态，布尔值变为未设置，状态保持原值并返回校验错误” | `Items.cs::Set` 对 `DELETE`/null 清除可选字段并拒绝清除 `status`；`Fields.cs::SetValue` 现对 User/MultiSelect 空数组同样移除字段值行；本次修复 `MultiSelect` 空行问题并补充 `HasValue` | 1D 清除布尔 `false` 后 `values` 不再包含该字段且布尔 `eq:false` 查询为 0；清除状态返回 400 后工作项快照不变；本次新增：多选数组清空后值消失、历史遗留空 `FieldValue` 行在 GET 与 `isEmpty` 中视为未设置、空多选查询校验返回 `empty_selection` |
| 2.4 迁移与恢复演练 | 同 1A/1C 迁移/备份恢复路径，1D 标量列和多选关联表由迁移创建 | 1A/1C/1D 共用旧库升级与恢复测试流程；P2/P3/P4 回归覆盖后续迁移下的字段值兼容 |
| 2.5 文档与记录 | `docs/guides/typed-field-values.md`、`docs/quality/p1-verification.md` | 本记录补充 |

### 1E 统一查询

| 任务/规格场景 | 实现位置（核验结果） | 测试对应（Release 通过） |
| --- | --- | --- |
| 1.1 搜索、归档范围和 AND/OR 条件树；场景“搜索命中两个项目及归档项并带 OR 条件，默认只返回当前项目活动匹配项，显式归档可读历史” | `Query.cs::Query` 先限定当前项目 `Items(projectId)` 和归档状态，再应用搜索和条件树；`Predicate` 组合 AND/OR 条件 | 1E 跨项目同名工作项与归档项测试：`archived=false` 仅 2 条当前项目活动匹配、`archived=true` 仅 1 条归档匹配，所有结果 `projectId` 均为当前项目 |
| 1.2 类型操作符和空值语义；场景“日期范围、多选全部包含、布尔等于否，未设置布尔不匹配，错误类型操作符返回定位到条件的错误” | `Query.cs::Predicate` 按字段类型限制操作符并校验值；本次修复 `isEmpty` 按字段真实值判断，兼容多选/User 空行；多选 `any`/`all` 空数组返回定位到条件的 `empty_selection` | 1E 组合日期 `gte/lte`、多选 `all`、布尔 `eq:false` 返回 1 条；另有本次补充的多选 `any` 断言；布尔清除后 `eq:false` 为 0；错误操作符 `Number contains` 返回 `path=filter.children[0]`；新增多选清空/遗留空行 `isEmpty` 断言和空多选校验断言 |
| 1.3 稳定排序、分组计数和分页；场景“静态数据同值含空值，连续读取各组游标，空值置后、按 Id 打破平局、所有页无重复遗漏且与组计数一致” | `Query.cs::Page`/`Bookmark` 以排序值和 Id 组成稳定键、空值恒置后、游标绑定项目/查询/分组；长文本游标使用边界 ID 与摘要；分组按选项顺序（非 status 追加未设置组） | 1E 对无排序及 Number/Date/Boolean/Text/URL/SingleSelect 排序、升降序逐组断言空值置后、同值按 Id 升序、全量与逐页游标结果一致、无重复遗漏、总数与分组一致；长文本 40000 字符游标长度受限且可继续；SQLite `EXPLAIN QUERY PLAN` 命中索引 |
| 2.4 迁移与恢复演练 | 同 1A/1C/1D 迁移/备份恢复路径；查询索引由迁移创建 | 1A 旧库升级/恢复与 1E 索引计划测试共同覆盖 |
| 2.5 文档与记录 | `docs/guides/project-query.md`、`docs/quality/p1-verification.md` | 本记录补充 |

### 1F MCP 工具契约

| 任务/规格场景 | 实现位置（核验结果） | 测试对应（Release 通过） |
| --- | --- | --- |
| 1.1 项目和字段发现工具；场景“依次发现研发与内容项目，返回各自状态字段 ID、选项 ID 和允许操作” | `server/Mcp/ToolContract.cs` 定义 `list_projects`、`discover_fields`，`discover_fields` 复用 `Workspace.Detail` 与角色判断；Schema 由 `JsonSchemaExporter` 生成 | 1F 对研发、内容项目分别发现，断言状态字段和选项与各自 HTTP 项目详情一致、`operations` 与当前可写工具集合一致、两项目字段/选项 ID 不混淆；断言原 1F 五个工具保留在 14 个工具中且输入/输出 Schema 含错误结构 |
| 1.2 查询、创建和单字段更新工具；场景“按发现 ID 创建任务并局部改状态，再用相同条件经 API 和工具查询，返回相同记录 ID，未指定属性不变” | `ToolContract.cs` 的 `query_items`/`create_item`/`set_field` 分别复用 `Workspace.Query`/`CreateItem`/`Set`；`SetRequest` 以版本转换 `If-Match` 语义 | 1F 用发现到的状态字段 ID 创建带正文任务，再设置新状态；返回标题、正文保持不变且版本递增；同一条件分别经工具和 HTTP 查询结果深度一致且返回相同工作项 ID |
| 1.3 过期选项和版本冲突错误映射；场景“使用已移除选项或旧版本提交，返回可区分的重新发现或重新读取提示，数据未被覆盖” | `ToolContract.cs::Recovery` 将 `invalid_option`/字段错误映射 `discover_fields`，版本冲突映射 `query_items`；错误码来自同一应用层 `Fault` | 1F 使用已移除选项调用 `set_field` 返回 `invalid_option` 且 `recovery=discover_fields`，与 API 错误码一致；以旧版本再次提交返回 `version_conflict` 且 `recovery=query_items`，两者错误码可区分，两次失败后数据保持先前成功写入内容 |
| 2.4 文档与记录 | `docs/guides/mcp-contract.md`、`docs/quality/p1-verification.md` | 本记录补充；后续 4A 已扩展的工具/传输由 P4 回归验证，不在本次重复实施 |

## 实际验证命令与结果

均在仓库根目录执行 Release 构建/测试；测试服务器绑定 `127.0.0.1:0` 随机端口。执行期间确认用户 `127.0.0.1:5088` 监听仍在，未停止或重启该进程。

### 1. 初始基线（修改前）

```powershell
dotnet run --project tests/P1 -c Release
```

```text
PASS 1A migration, restore, archive, OpenAPI
PASS 1B concurrency, PATCH, ETag, archive
PASS 1C choice impact, transactional rollback, defaults
PASS 1D typed round trips, validation, deduplication
PASS 1E filters, scope, pagination, SQLite index plans
PASS 1F MCP schemas, discovery, API parity, recovery
```

### 2. 先加入回归测试、修复前复现失败

```powershell
dotnet run --project tests/P1 -c Release
```

```text
PASS 1A migration, restore, archive, OpenAPI
PASS 1B concurrency, PATCH, ETag, archive
PASS 1C choice impact, transactional rollback, defaults
PASS 1D typed round trips, validation, deduplication
Unhandled exception. System.Exception: clear multiselect removes value
   at Program.<<Main>$>g__Check|0_1(Boolean condition, String message) ...
   at Program.<Main>$(String[] args) ... tests/P1/Program.cs:line 209
```

退出码 1。失败点为新增断言：`PUT` 多选空数组后 GET 仍返回该字段空数组值。

### 3. 修复后 Release 构建与回归

```powershell
dotnet build server/Projects.csproj -c Release
```

```text
  Projects -> C:\Users\0sdf0\source\repos\MinGo.Projects\server\bin\Release\net10.0\Projects.dll

已成功生成。
    0 个警告
    0 个错误
```

```powershell
dotnet run --project tests/P1 -c Release
```

```text
PASS 1A migration, restore, archive, OpenAPI
PASS 1B concurrency, PATCH, ETag, archive
PASS 1C choice impact, transactional rollback, defaults
PASS 1D typed round trips, validation, deduplication
PASS 1E filters, scope, pagination, SQLite index plans
PASS 1F MCP schemas, discovery, API parity, recovery
```

```powershell
dotnet run --project tests/P2 -c Release
```

```text
PASS 2A migration defaults, idempotent startup, copy, repair, isolation
PASS 2D optional columns, atomic moves, rank persistence, conflicts
```

```powershell
dotnet run --project tests/P3 -c Release
```

```text
PASS 3A setup, no auto-claim, logout, restart persistence
PASS 3A role matrix, last owner protection, User field multi-select
PASS 3B comments, hierarchy cycle checks, transactional activity diff
PASS 3C conflict snapshot, authorized SSE, removal closes stream
PASS P5 admin capability guard and quick-create field overrides
PASS 3D backup/restore, persisted keys, same-origin hosting, health and migration gate
```

```powershell
dotnet run --project tests/P4 -c Release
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
PASS 1.3 audit records actor, token, targeted project, source and result; logs/audit redact credentials and full payloads
PASS 1.1/1.2 revoked token rejects next MCP/CLI call even with valid cookie and is audited without fallback
PASS 1.1 backup/restore preserves active tokens, audit rows, work items and collaboration history
PASS 4A Agent access verification complete (15 groups)
```

## 阻塞与边界

- 无阻塞项。
- 1F 归档任务的“范围外：公开 MCP 服务与令牌签发”仍由后续 4A 承担；本次未重复修改，仅回归确认原有 5 个工具契约保留。
- 1D 归档任务中 User 的成员校验由后续 3A 交付；当前仓库已包含该能力，本次仅在不破坏后续行为的前提下统一了空数组清空与空行读取语义。
- 未执行提交、推送或任何对 `5088` 开发服务器的停止操作。
