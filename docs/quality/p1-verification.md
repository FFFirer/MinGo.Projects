# P1 验证与需求覆盖记录

2026-12-22 对已归档的 1B–1F 完成补充核验与独立验收，修复多选空数组清空及空值查询语义，详见 [补充验收记录](p1b-p1f-verification.md)。下文保留原交付时的验证记录。

记录日期：2026-12-19。范围：路线图 P1 阶段 1A–1F，对应需求 R01、R02、R03、R04、R10（写入冲突部分）、R12（进程内契约）。

## 需求覆盖

| 需求 | 工作包 | P1 已覆盖 | 后续工作包边界 | 验证入口 |
| --- | --- | --- | --- | --- |
| R01 | 1A 项目生命周期 | 列表/创建/详情/改名/Markdown 描述、归档与幂等恢复、归档写入保护、原型库增量迁移与默认值回填 | 表格/看板默认视图配置由 2A 交付 | `tests/P1` 1A、`tests/smoke.ps1` |
| R02 | 1B 工作项生命周期 | 项目内编号与 Rank、并发分配、正文与局部 PATCH、归档/恢复、编号不复用 | 表格内联编辑与详情抽屉由 2B 交付 | `tests/P1` 1B |
| R10 | 1B 工作项生命周期 | 统一版本号、`If-Match`、428 缺失与 412 过期冲突保护、旧提交不覆盖 | SSE 实时更新与多端草稿处理由 3C 交付 | `tests/P1` 1B、1F |
| R03 | 1C 字段定义、1D 类型化字段读写 | 字段增改/排序/默认值校验、唯一必需状态、选项影响预览与事务替换、各类型读写/清除/去重/项目隔离 | `User` 类型保持停用，成员校验由 3A 交付 | `tests/P1` 1C、1D、`tests/smoke.ps1` |
| R04 | 1E 统一查询 | 项目范围、搜索、归档范围、AND/OR 条件树、类型操作符与空值语义、稳定排序/分组/游标分页、索引计划 | 表格与看板接入同一查询由 2B–2D 交付 | `tests/P1` 1E、1F |
| R12 | 1F MCP 工具契约 | 5 个进程内工具 Schema、项目隔离的字段发现、查询/创建/单字段更新复用应用用例、错误恢复提示、与 API 结果一致 | 公开 MCP 传输与令牌由 4A 在 3A 授权后交付 | `tests/P1` 1F |

## 自动化验证结果

在仓库根目录执行，结果均为退出码 0：

```powershell
dotnet run --project tests/P1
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
./tests/smoke.ps1
```

```text
Build succeeded: 0 warnings, 0 errors
PASS
```

```powershell
pnpm --dir web build
```

```text
tsc --noEmit && vite build
✓ built
```

```powershell
openspec validate --changes --strict
```

```text
Totals: 19 passed, 0 failed (19 items)
```

## 测试证据要点

- **1A 迁移与生命周期**：从 `Initial` 迁移的含任务旧库升级到 `DataCore`，回填默认状态、编号与不同 Rank；备份恢复回旧版本；改名、Markdown 描述与清空描述；归档列表过滤、项目归档后创建工作项与字段更新均被拒绝；恢复后数据与配置与归档前一致。
- **1B 并发与版本**：并发创建编号不同，归档后编号不复用；缺 `If-Match` 返回 428，旧版本字段写入返回 412 且原数据不变；局部 PATCH 保留正文、字段与 Rank，响应 ETag 与版本同步；归档隐藏、恢复保留编号和字段值。
- **1C 字段与选项**：跨项目默认值被拒绝且配置不变；状态不可停用，普通停用字段不可写；重命名状态选项保留值；影响预览计数正确，缺少替代项返回 409；用触发器模拟删除中途失败时引用、默认值与选项全部回滚。
- **1D 类型化值**：`0`、`false`、有效日期、文本与 HTTPS 地址按原类型回读；非法日期与非 HTTP(S) 链接被拒绝；多选含外部项目选项整次失败且版本不变，重复选项去重；清除 `false` 值后变为未设置，清除状态返回 400 且原记录不变。
- **1E 查询**：跨项目搜索、归档项与 OR 条件默认只返回本项目活动记录，归档查询可读历史；组合日期范围、多选 `all`、布尔 `eq:false` 排除未设置值，错误操作符返回定位到条件子节点的 `path`；数字、日期、布尔、文本、链接与单选排序覆盖相同值与空值，空值始终置后、同值按 Id 排序、逐页游标与组计数一致且无重复遗漏；SQLite 项目排序与字段选项查询命中索引。
- **1F MCP 契约**：5 个工具输入/输出 Schema 包含错误结构；研发与内容项目分别发现各自状态字段与选项且 ID 不混淆；按发现 ID 创建并局部改状态保留正文与标题；已移除选项返回 `discover_fields`，旧版本返回 `query_items`，两次被拒后数据未被覆盖；相同条件经工具与 HTTP 查询结果深度一致。

## 已知边界

- P1 不注册公开 MCP 服务，不处理认证、成员权限或令牌。
- R10 仅覆盖写入冲突保护，不含实时推送。
- R01 默认表格/看板视图配置随 2A 落地；Web 原型已适配 `If-Match`，完整编辑界面随 P2 交付。
