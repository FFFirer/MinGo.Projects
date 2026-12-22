# P2 提案 2A–2E 实现与测试核验记录

归档状态：五项提案已归档至 `openspec/changes/archive/2026-12-19-p2{a,b,c,d,e}-*`（另含后续归档的 `2026-12-22-remove-board-drag`）；原归档目录、任务、规格和交付历史保持不变。本次补充核验由当前指定模型直接完成，未派生其他代理；独立验收由 Codex 执行。

记录日期：2026-12-22。核验范围：已归档提案 2A 视图与导航、2B 表格与详情、2C 查询工具栏、2D 看板移动、2E 体验回归，以及对应现行规格、归档规格/设计和 `docs/quality/p2-verification.md`。仅执行 Release 构建与接口回归；未运行浏览器套件（Codex 正在执行）；未改动 `docs/quality/p5-screenshots/` 截图；未触碰正在监听的 `5088` 用户服务；未提交或推送。

## Codex 独立验收

2026-12-22，Codex 审查 Flash 交付的源码、真实 API 回归和文档差异，对照 2A–2E 归档任务及现行规格核对。实现命令显式指定 `opencode2 run --model opencode-go/deepseek-v4.1-flash`，输出确认 `orchestrator · deepseek-v4.1-flash`。

- 修复后独立执行 `dotnet run --project tests/P2 -c Release`，2A（含空多选拒绝及不落盘）、2D 全部 PASS，退出码 0。
- 独立执行 `node tests/e2e/run.mjs`，P5 单元测试、P0 全套、2A–2E 及 3A–3C 浏览器场景全部 PASS，退出码 0。该轮运行在本次后端单行修复前完成；修复后的空数组路径由上述 P2 真实 API 测试单独验证。
- 独立执行 `pnpm --dir web build` 成功；`openspec validate --all --strict` 为 57 passed、0 failed；`git diff --check` 通过。
- P1 Release 回归由 Flash 执行并通过，Codex 未重复执行。浏览器运行生成的截图已恢复至原版本，交付不含截图变动。

验收结论：2A–2E 通过，无阻塞项。归档历史保留；2D 按现行规格保留键盘跨列移动并禁用显式排序下移动，移除拖动与同列排序入口。未提交或推送。
## 结论

2A–2E 的已勾选任务均有对应实现和自动化测试，未重复实施已完成功能。核验中发现并修复 2A 视图筛选校验的一个真实缺陷：

- 现行 `SetValue` 对 `MultiSelect` 空数组会移除字段值行，但 `server/Application/Views.cs` 的 `ValidateFilter` 仍执行 `sample.Values.Single().Selections.Count == 0`。保存视图或修改视图配置时，只要筛选条件使用 `any`/`all` 且值为空数组，就会抛出 `InvalidOperationException: Sequence contains no elements`，接口返回 500。
- 已先加入真实 API 回归测试并运行 Release 复现 500，再将校验改为 `SingleOrDefault()` 判空并返回 `400 empty_selection`（`path: filter.value`）；失败请求不写入视图表，`POST /views` 不新增视图，`PATCH /views/{id}` 不改动原配置。

同类校验路径已逐一检查：`server/Application/Query.cs` 的 `Predicate` 已对 `MultiSelect` 使用 `sample.Values.SingleOrDefault()` 并在空数组/空行时返回 `empty_selection`；`server/Application/Fields.cs` 的 `Default` 先检查 `sample.Values.Count == 0` 再取唯一行；`Items.cs`、`Moves.cs` 未再对 `SetValue` 后的示例值使用无保护的 `Single()`。本次仅需修复 `Views.cs` 一处。

## 修改内容

| 文件 | 修改 | 目的 |
| --- | --- | --- |
| `tests/P2/Program.cs` | 新增真实 API 回归：创建多选字段后，`POST /views` 携带 `any` 空数组返回 400 `empty_selection` 且不新增视图；`PATCH /views/{id}` 携带 `all` 空数组返回 400 `empty_selection` 且原配置不变 | 先复现 500 缺陷，并锁定空数组筛选不得落盘 |
| `server/Application/Views.cs` | `ValidateFilter` 将 `sample.Values.Single()` 改为 `sample.Values.SingleOrDefault() is not { Selections.Count: > 0 }`，返回 `empty_selection` | 最小修复，保持与 `Query.cs` 空多选校验语义一致 |
| `docs/quality/p2a-p2e-verification.md` | 新增本记录，逐项映射 2A–2E 需求、实现与测试及实际 Release 结果 | 补充核验与验收依据 |
| `docs/plan/proposals.md`、`docs/quality/p2-verification.md` | 链接本记录，并注明现行 2D 已按 `remove-board-drag` 移除卡片拖动与同列手动排序入口 | 保持索引与现行规格一致，归档历史不改写 |

核验开始时的仓库基线为 `9d77967 fix: correct empty field semantics and record P1B-P1F acceptance`；未修改归档目录与 `docs/quality/p5-screenshots/` 截图。

## 需求、实现与测试对应

### 2A 视图与导航

| 任务/规格场景 | 实现位置（核验结果） | 测试对应 |
| --- | --- | --- |
| 1.1 为存量与新项目生成默认表格和状态看板；重复启动已升级应用只有一份默认视图集合 | `server/Migrations/20261218173300_P2Views.cs` 为存量项目生成默认视图；`server/Application/Views.cs::DefaultConfig/DefaultViews/EnsureDefaultViews`；`Projects.cs` 新建项目时生成默认视图 | `tests/P2` 2A：旧库迁移后默认“表格/看板”及 `groupBy`、备份恢复后已应用迁移数、重复启动幂等、新项目默认视图配置与 `groupBy` |
| 1.2 命名保存、复制、改名和删除保护；复制后改配置再删原视图副本独立、任务数不变、最后视图不可删 | `Views.cs::CreateView/CopyView/EditView/DeleteView/EnsureViewName/UniqueCopyName`；`server/Program.cs` 视图路由与错误映射 | `tests/P2` 2A：创建/复制/修改布局列宽卡片字段、原视图独立、改名、重名 409、删除保留工作项、跨项目视图 404、最后视图 409；`tests/e2e` `scenarioViews` / `scenarioToolbar` 视图复制 |
| 1.3 项目、视图、工作项深链及配置修复；停用筛选字段显示待修复并替换恢复，跨项目 ID 无法打开 | `Views.cs::ValidateConfig/ValidateFilter/MapView` 返回 `issues`；`web/src/App.tsx::loadRoute/repairView` 暂停查询与修复面板；路由支持 `/{itemId}`；`web/src/query.ts::replaceFieldEverywhere` | `tests/P2` 2A：停用字段 `filter.fieldId` issue、修复后清除、跨项目字段拒绝；`tests/e2e` `scenarioViews`（待修复面板、无查询请求、替换后恢复、跨项目链接不打开）、`scenarioTable` 工作项深链；本次新增空多选配置 400 不落盘 |
| 2.4 空库和上一版本库迁移、引用完整性、恢复演练 | 同上 `P2Views` 迁移与启动自动迁移；`tests/P2` 回滚到 `20261218163416_DataCore` 验证恢复 | `tests/P2` 2A 迁移/备份恢复流程 |
| 2.5 R05 覆盖与使用说明、测试记录 | `docs/guides/saved-views.md`、`docs/quality/p2-verification.md` 已记录 | 本记录补充实现/测试映射与本次 Release 结果 |

### 2B 表格与详情

| 任务/规格场景 | 实现位置（核验结果） | 测试对应 |
| --- | --- | --- |
| 1.1 快速添加与行内键盘编辑；Enter 只创建一条，Esc 取消不发送更新请求 | `web/src/TableView.tsx::addItem/startEdit/cancelEdit/commitEdit/onEditorKeyDown`（提交保护、composition 检查、Esc 仅清本地草稿）；`server/Application/Items.cs` 字段/标题写入 | `tests/e2e` `scenarioTable`：快速添加计数 `creates === 1`、编辑状态后 Esc 值不变且 `fieldWrites === 0` |
| 1.2 项目设置、字段配置及列显隐和宽度；新增数字字段提交非法值显示字段错误保留草稿，修正后重试回读 | `web/src/ProjectSettings.tsx` 字段管理；`web/src/ViewSettingsDialog.tsx` 列显隐/顺序/宽度；`web/src/TableView.tsx` 数字输入校验与草稿；`server/Application/Fields.cs` 定义/默认值/选项校验 | `tests/e2e` `scenarioTable`：项目设置新增“估算”Number 字段、输入 `abc` 提示“请输入有效数字”并保留草稿、改 `42` 后回读且刷新保留、列宽/顺序/显隐保存并持久化；`tests/P1` 1C/1D 后端字段与类型校验 |
| 1.3 详情抽屉及安全 Markdown 预览；含脚本正文关闭后不执行、筛选/滚动/焦点保持 | `web/src/DetailDrawer.tsx` 抽屉与 `renderMarkdown`；`web/src/markdown.ts` 先转义 HTML、仅允许 `http`/`https` 链接、禁用任务项；`App.tsx::openDetail/finishCloseDetail` 保存筛选/滚动/触发器焦点 | `tests/e2e` `scenarioTable`：`<script>` 未执行、`javascript:` 降级、筛选值保持、滚动位置保持、关闭后焦点回到触发按钮、工作项深链重新打开详情 |
| 2.4 R02/R03/R06 覆盖与使用说明、测试记录 | `docs/guides/table-editing.md`、`docs/quality/p2-verification.md` | 本记录补充 |

### 2C 查询工具栏

| 任务/规格场景 | 实现位置（核验结果） | 测试对应 |
| --- | --- | --- |
| 1.1 统一搜索、条件组、排序和分组；表格切看板请求相同筛选范围并返回同一组工作项 | `web/src/query.ts::queryFromConfig/operatorsFor/validFilter`；`web/src/Toolbar.tsx`、`FilterEditor.tsx`；`web/src/App.tsx::runBaseQuery`；`server/Application/Query.cs::Query/Predicate` | `tests/e2e` `scenarioToolbar`：表格/看板 `tableIds === boardIds`、请求 `search/filter/archived` 范围一致、与直接接口结果 ID 一致；`tests/P1` 1E 类型操作符/分页/分组；`tests/P2` 2D 可选分组列与未设置列 |
| 1.2 保存、重置和链接分享；保存组合条件后临时改动，重置恢复最后保存条件，分享链接不含临时草稿 | `App.tsx::saveView/resetDraft/shareUrl`；`Toolbar.tsx` 保存/重置/分享面板；`server/Application/Views.cs::EditView` | `tests/e2e` `scenarioToolbar`：保存后分享链接仅含项目/视图 ID、无 `?`、临时搜索后重置恢复、新页面打开分享链接恢复保存搜索与两层筛选；`tests/P2` 2A 视图配置保存/修复 |
| 1.3 隔离分页游标并丢弃过期响应；连续输入后切换项目旧请求晚到不覆盖新项目、新项目从第一页开始 | `Query.cs::Bookmark/Decode/Page` 游标绑定项目+查询+分组；`App.tsx::loadRoute/runBaseQuery/loadMore` 的 `querySeq/queryAbort/routeSeq` 检查与去重 | `tests/e2e` `scenarioToolbar`：旧项目 55 条分页加载、延迟旧请求后切换新项目、释放旧响应新项目仍只有自身 2 条且搜索为空；`tests/P1` 1E 稳定分页/游标；`tests/P2` 2D 移动查询 |
| 2.4 R04/R05 覆盖与使用说明、测试记录 | `docs/guides/query-toolbar.md`、`docs/quality/p2-verification.md` | 本记录补充 |

### 2D 看板移动

> 现行规格说明：归档 2D 任务 1.3 与 2.3 记录了当时的“键盘同列移动和持久化手动排序”界面验收。后续 `2026-12-22-remove-board-drag` 已归档并同步现行规格（`openspec/specs/board-moves/spec.md`、`board-workspace/spec.md`、`docs/guides/board-moves.md`）：看板不提供卡片拖动、拖放落点、上移/下移按钮或同列手动排序入口，只保留“移动到列”选择器与显式排序禁用；服务端 `/move` 契约与原子 Rank 更新保留。本记录按现行规格核验，不恢复已移除的拖动或同列排序入口。

| 任务/规格场景 | 实现位置（核验结果） | 测试对应 |
| --- | --- | --- |
| 1.1 单选字段、空列和未设置列；可选优先级分组全部选项有列，无值任务单独列且只出现一次 | `server/Application/Query.cs::Query` 按选项序生成分组并为非 status 追加未设置列；`web/src/BoardView.tsx` 渲染空列/未设置列与卡片字段 | `tests/P2` 2D：优先级 4 组含未设置、全部 ID 去重后 4 条、未设置列仅 i3/i4、状态列 4 列；`tests/e2e` `scenarioBoard`：4 列含“未设置”、每项只出现一次、卡片字段保存持久化 |
| 1.2 跨列原子移动和失败回滚；版本冲突分组值与 Rank 均未提交、界面回原列提示 | `server/Application/Moves.cs::Move` 单事务校验 ETag/分组/相邻项，原子写值与 Rank 并递增版本；`web/src/App.tsx::moveItem` 乐观更新与快照回滚；`Program.cs` `/move` 路由 | `tests/P2` 2D：跨列顺序与版本、同列/相邻重排、版本冲突 412 原子不变、非法邻居 409 原子不变、可选字段移入未设置与状态必填 400；`tests/e2e` `scenarioBoard`：版本冲突回滚目标列且服务端 `rank/choice` 未变、成功后刷新保留 |
| 1.3 键盘移动与顺序持久化（按现行规格：跨列选择器键盘可操作、显式排序禁用，不提供同列排序入口） | `web/src/BoardView.tsx` 每卡 `移动 {title} 到列` 下拉原生键盘操作、`explicitSort` 禁用与提示；`Moves.cs::RankBetween/RebalanceRanks` 保留 Rank 间隔重排；`remove-board-drag` 移除拖动与上下移动控件 | `tests/P2` 2D：Rank 顺序、重排不丢失、冲突回滚；`tests/e2e` `scenarioBoard`：显式日期排序禁用移动控件并显示提示、无 `.drag-handle`/`draggable`/上移下移按钮、拖放事件 0 次移动请求且布局和服务端项不变、跨列移动刷新保留；`run.mjs::assertBoardDragIgnored` |
| 2.4 R07 覆盖与使用说明、测试记录 | `docs/guides/board-moves.md`、`docs/quality/p2-verification.md`、`openspec/changes/archive/2026-12-22-remove-board-drag/verification.md` | 本记录补充；未重新引入拖动或同列排序入口 |

### 2E 体验回归

| 任务/规格场景 | 实现位置（核验结果） | 测试对应 |
| --- | --- | --- |
| 1.1/2.1 研发与内容双项目、不同状态集合和同名工作项；归档/恢复只在本项目可见，恢复后编号不变 | `server/Application/Projects.cs::Write`、`Items.cs::ArchiveItem/ListItems`、`Query.cs::Query` 按 `ProjectId` 限定；`App.tsx` 项目路由与 `showArchived` 查询开关 | `tests/e2e` `scenarioRegression`：研发项目搜索显示自身 `#1`、归档隐藏、归档查询可见、恢复后 `#1` 不变、内容项目只显示自身 `#1`；`tests/P1` 1A/1B/1E 隔离与归档；`tests/P2` 2A 跨项目视图/字段隔离 |
| 1.2/2.2 表格与状态/优先级看板一致性；先改优先级再改状态刷新互不影响，移出开发后开发视图隐藏，等价查询 ID 集合一致 | `web/src/App.tsx` 查询/视图加载、`query.ts::queryFromConfig`；`server/Application/Items.cs::Set` 按字段独立写入；`Query.cs` 统一结果集 | `tests/e2e` `scenarioRegression`：改优先级后状态仍“开发”、改状态为“评审”刷新二者独立持久化、“开发中”保存视图隐藏任务丙、表格/状态看板/优先级看板/直接查询 ID 集合一致；`tests/P2` 2D 分组查询与 `tests/P1` 1E 查询语义 |
| 1.3/2.3 桌面、窄屏、空态和键盘焦点；390px 重置筛选恢复列表、键盘开关详情焦点回到触发控件、无横向溢出 | `web/src/TableView.tsx`/`BoardView.tsx` 空态与重置；`App.tsx::restoreFocus`；`web/src/style.css` 响应式布局 | `tests/e2e` `scenarioRegression`：390px 无结果提示“重置筛选”恢复 4 行、无侧栏、页面与详情抽屉 `scrollWidth - innerWidth <= 1`、Enter 打开详情 Esc 关闭后焦点回触发按钮 |
| 2.4 R01–R07 覆盖与使用说明、测试记录 | `docs/guides/experience-regression.md`、`docs/quality/p2-verification.md` | 本记录补充 |

## 实际验证结果

以下命令均在仓库根目录执行，测试服务器绑定 `127.0.0.1:0` 随机端口，未触碰 `5088` 服务。

### 1. 先加入回归测试，修复前 Release 复现失败

```powershell
dotnet run --project tests/P2 -c Release
```

```text
Unhandled exception. System.Exception: POST 93874d83-2cc0-4a81-a1b7-a00b2d696adc/views: InternalServerError System.InvalidOperationException: Sequence contains no elements
   at System.Linq.ThrowHelper.ThrowNoElementsException()
   at System.Linq.Enumerable.Single[TSource](IEnumerable`1 source)
   at MinGo.Projects.Application.Workspace.ValidateFilter(Project p, JsonElement filter, String path, Boolean depth, List`1 issues) in ...\server\Application\Views.cs:line 114
   at MinGo.Projects.Application.Workspace.ValidateConfig(Project p, JsonElement config) in ...\server\Application\Views.cs:line 135
   ...
```

退出码 `-532462766`（.NET 未处理异常），确认根因与缺陷描述一致。

### 2. 最小修复后 P2 Release 回归

```powershell
dotnet run --project tests/P2 -c Release
```

```text
PASS 2A migration defaults, idempotent startup, copy, repair, isolation, empty selection rejection
PASS 2D optional columns, atomic moves, rank persistence, conflicts
```

退出码 `0`。新增断言确认 `any`/`all` 空数组均返回 `400 empty_selection`（`filter.value`），`POST` 不新增视图、`PATCH` 不覆盖原配置。

### 3. P1 Release 回归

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

退出码 `0`。

### 4. 浏览器回归与差异约束

按本次要求未执行 `node tests/e2e/run.mjs`（Codex 正在执行浏览器套件），以上浏览器场景映射基于仓库现有用例与实现核对，不宣称本次重新运行。未改动 `docs/quality/p5-screenshots/` 下截图、未启动或停止 `5088` 服务、未提交或推送。

## 阻塞与边界

- 无阻塞项。2A–2E 归档任务均已有实现与测试；本次仅修复保存视图空多选筛选返回 500 的缺口并补充核验记录。
- 归档材料保留原样；后续 `remove-board-drag` 对 2D 界面的调整以现行规格为准，服务端 `/move` 原子契约保持。
- 浏览器套件与构建、规格校验的独立执行结果见上方 Codex 独立验收。
