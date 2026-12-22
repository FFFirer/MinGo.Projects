# P4C 日期路线图验证与需求覆盖记录

记录日期：2026-12-22。范围：路线图 P4 工作包 4C（日期路线图），对应需求 R04、R05 扩展：保存日期字段映射并投影统一查询、显式处理缺失日期与反向区间、复用版本化日期更新使表格与时间轴同步且不产生额外任务副本。

不包含关键路径计算、依赖图或资源调度；不引入新的数据表或时间轴专用写接口。

## 需求覆盖

| 规格要求 / 场景 | 实现 | 验证入口 |
| --- | --- | --- |
| 保存日期字段映射并投影统一查询 | 视图 `schemaVersion: 1` 扩展 `layout: "timeline"` 与 `startFieldId` / `endFieldId`；`Views.ValidateConfig` 校验开始/结束映射必填、字段存在且类型为 `Date`（错误 `invalid_date_mapping` / `invalid_date_field` / `invalid_field`），停用字段产生 `field_disabled` 修复项；`normalizeConfig` / `queryFromConfig` 保留映射与筛选；时间轴只使用 `/api/projects/{id}/items/query` 返回的统一查询工作项（过滤/搜索/归档/排序一致），不新增数据源 | `tests/P4C` 第 1 组：创建时间轴视图保存映射与筛选，重载后保持；统一查询返回包含缺失/反向日期的匹配工作项且无重复；非法映射 400；停用字段产生修复 issue 并可通过替换日期字段修复；复制视图保留映射与筛选。`tests/e2e` `scenarioTimeline`：从当前筛选表格通过“视图菜单 → 路线图布局 → 另存为”创建视图，刷新后保留映射/条件，筛选外任务不出现。`tests/unit/p5.mjs`：`normalizeConfig` / `queryFromConfig` / `replaceFieldEverywhere` / `defaultTimelineFields` / `timelinePlacement` / `timelineRange` 断言 |
| 同日开始结束显示一天；区间包含首尾 | 前端 `TimelineView` 使用 `timelinePlacement` 计算 `days = round((end-start)/86400000)+1`；以日历日 `yyyy-MM-dd` 解析（拒绝非法日期）；条形 grid span 与 `data-days`、可见文本、`aria-label` 同步；范围计算取有效任务最早开始至最晚结束；条形用户可点击打开详情 | `tests/unit/p5.mjs`：同日 `days === 1`、跨日 5 天；`tests/e2e`：同日任务 `.timeline-bar` `data-days="1"` 且无障碍名称含“共 1 天”，跨日任务 `data-days="5"`，刷新后仍正确 |
| 缺少日期在对应异常区域可见、不绘制错误时间条 | 前端将每个查询工作项分类为 `valid` / `missing` / `reversed`：缺少任一日期进入“待补日期”区域；结束早于开始进入“区间错误”区域；异常记录保留标题、可编辑日期输入，但不渲染 `data-timeline-bar` 时间条；日期映射未配置时提示并保留全部记录在待补区域 | `tests/e2e`：缺少结束日期任务位于 `data-exception="missing"` 区域，反向区间任务位于 `data-exception="reversed"` 区域且两者均无 `.timeline-bar[data-item-id]`；修复结束日期后任务离开待补区域并出现 2 天有效条 |
| 复用版本化日期更新，表格显示新日期且无额外副本 | `TimelineView` 日期输入调用既有 `PUT/DELETE /api/projects/{projectId}/items/{itemId}/fields/{fieldId}` 并携带工作项 `If-Match: "<version>"`；成功后 `App.itemChanged` 重新查询统一结果；服务端继续沿用版本冲突 412（含当前快照）、无效日期 400、缺版本 428、角色权限与归档只读规则；不创建副本或路线图专用实体 | `tests/P4C` 第 2 组：正确版本更新日期后版本 +1；表格/统一查询读到新日期；旧版本 412 `version_conflict` 且值不变；非法日期 400；Viewer 403；缺版本 428；工作项总数不变。`tests/e2e`：在时间轴“待补日期”区域修改结束日期 `2026-12-23` 后出现 2 天条形，切回表格同一工作项行显示 `2026-12-23`，筛选集合与任务数量不变（无额外副本） |
| 修复与配置兼容 | `replaceFieldEverywhere` 同步替换 `startFieldId` / `endFieldId`；禁用日期字段时视图进入既有修复面板；复制/保存/草稿/分享、表格/看板全部既有行为保持；窄屏路线图横向滚动、标签列收窄、异常区堆叠，无页面级溢出 | `tests/P2`（视图迁移/修复/隔离）、`tests/P4C`（停用/修复）、`tests/e2e` 全部既有 P5/P2/P3 场景与 `pnpm --dir web build` 通过 |
| 使用说明与覆盖记录 | [日期路线图使用说明](../guides/timeline-view.md) 记录配置格式、创建/刷新流程、投影/异常规则、版本化编辑、权限与范围外内容；本记录覆盖 R04、R05 扩展 | 文档与本记录 |

## 自动化验证结果

在仓库根目录执行：

```powershell
dotnet run --project tests/P4C
```

```text
PASS 1.1/2.1 timeline date mapping and filters persist across reload and project unified query rows
PASS 1.3/2.3 timeline edits reuse versioned date update, table sees new date and no extra item copy
PASS 4C Timeline view verification complete (2 groups)
```

前端与浏览器验证：

```powershell
node tests/unit/p5.mjs
pnpm --dir web build
node tests/e2e/run.mjs
```

```text
PASS P5 unit: markdown safety/formatting and view draft helpers
pnpm --dir web build -> tsc --noEmit && vite build 成功
tests/e2e/run.mjs -> exit 0，含：
  PASS 4C timeline create-from-filter, mapping/filter persistence, exceptions and versioned date edit
  PASS 4B external event settings, explicit mapping and drawer run references/results
  以及 P0/P2A–2E/P3/P4B 回归全部 PASS
```

相关回归（2026-12-22 实际执行）：

```text
dotnet run --project tests/P1 -> exit 0, PASS 1A–1F
dotnet run --project tests/P2 -> exit 0, PASS 2A / 2D
dotnet run --project tests/P3 -> exit 0, PASS 3A–3D
dotnet run --project tests/P4 -> exit 0, PASS 4A (15 groups)
pwsh ./tests/smoke.ps1 -> PASS
openspec validate --all --strict -> 57 passed, 0 failed
openspec validate --changes --strict -> 23 passed, 0 failed
```

## 测试证据要点

- **映射与刷新**：`P4C` 保存 `layout=timeline`、`startFieldId`、`endFieldId`、`filter`（label=keep）后，`GET /views/{id}` 与 `GET /views` 都保留映射与条件；`tests/e2e` 通过 UI 另存为“日期路线图”视图，API 回读配置包含日期映射和当前筛选，`page.reload()` 后下拉值与筛选结果仍一致。
- **统一查询投影**：`P4C` 的统一查询返回 5 条 keep 记录（包含缺少结束、缺少两个日期、反向区间）且 ID 无重复；同日任务开始/结束值均为 `2026-12-22`。`tests/e2e` 时间轴有效区 2 条（同日 1 天、跨日 5 天），待补日期区含缺少结束任务，区间错误区含反向任务，筛选外 `drop` 任务未出现。
- **异常处理**：缺少结束任务与反向任务均不渲染 `.timeline-bar`；编辑缺少结束任务的结束日期为 `2026-12-23` 后，该工作项从待补日期区消失、出现 `data-days="2"` 条形，无业务错误与页面异常。
- **版本化更新**：`P4C` 使用正确版本更新 `end` 后工作项版本 +1，旧版本更新返回 412 且数据库值不变；无效日期返回 400；Viewer 403；缺少 `If-Match` 返回 428；全部日期编辑后项目工作项数量不变。`tests/e2e` 切回表格后同一行日期列显示 `2026-12-23`，筛选结果仍为同一 4 个任务 ID，无额外任务副本。
- **配置修复**：停用结束日期字段后视图 `issues` 返回 `endFieldId` + `field_disabled` + `fieldType=Date`；替换为另一 Date 字段后 issues 清空；复制视图完整保留映射/筛选。
- **前端契约**：`tests/unit/p5.mjs` 固化同日 1 天、区间 5 天、缺失/反向分类、`timelineRange` 日期序列、映射默认值与字段替换；生产构建（TypeScript + Vite）成功。

## 已知边界

- 时间轴仅按项目日历日（`yyyy-MM-dd`）投影，不做时区转换、关键路径、依赖关系或资源分配。
- 时间轴不提供批量拖拽改期；日期编辑通过每行的原生日期输入复用版本化字段更新，因此冲突/校验/权限行为与表格/详情完全一致。
- 缺失日期/反向区间仅在视图层分类展示，不修改数据库中的日期值；需由有写权限的成员修正。
- 未执行 git 提交、推送或 OpenSpec 归档；验证使用临时 SQLite 数据库与隔离临时目录。
