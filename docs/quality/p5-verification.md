# P5 P0-01–P0-19 验证记录

记录日期：2026-12-22。范围：[P5 实施计划](../plan/p5-ui.md) 的 P0 核心改造 19 项（P0-01 至 P0-19）。P1 增强项按计划未实施。前端保留 SolidJS 2.0.5、Tailwind CSS 4、DaisyUI 5、Lucide；服务端保持当前 API 契约，仅补充会话 `isAdmin`/管理能力接口与创建时显式字段覆盖。由主代理最终验收后分组提交，OpenSpec 已于 2026-12-22 归档。

## 逐项实现与验证

| 编号 | 交付内容 | 自动化验证 |
| --- | --- | --- |
| P0-01 | `style.css` 语义变量与深色/浅色作用域、随仓库分发的本地 Inter woff2（`web/public/InterVariable.woff2` + `Inter-OFL.txt`，CSS `url()`）+ 系统中文字体、单色几何 Logo/favicon、14px 正文/32px 按钮/6px 控件/8px 卡片/12px 弹窗/16px 图标、主操作黑白反转、蓝色链接与焦点、无外部 CDN | `tests/e2e` P0-01/02/03：计算样式、Logo/favicon、本地字体与许可证响应、无外链节点、拦截外部请求重载通过、390px 表单宽度 |
| P0-02 | `theme.ts` 浅色/深色/跟随系统按账户记忆；`index.html` 首屏色彩脚本；`matchMedia` 监听；存储失败当次仍生效；退出/切换账户隔离偏好 | P0-01/02/08：深色刷新保持、深色抽屉与选中线反转、跟随系统切换、localStorage 抛错提示、双账户主题隔离、顶部选中线 |
| P0-03 | `Auth.tsx` 无边框居中 320–360px 表单、几何 Logo、中文标签与错误；未初始化只显示初始化；服务端一次性初始化；失败不泄露密码 | P0-01/02/03：未初始化页面、390px 自适应、重复初始化 409、错误登录就地中文提示且不含密码、修正重试成功 |
| P0-04 | 根路径项目首页：授权项目、搜索、名称排序、默认隐藏归档/显示归档、新建项目弹窗、统一线性图标、最大宽 1200px、空项目/无匹配引导、深链回到原目标 | P0-04/05/13：仅授权项目、归档筛选与徽标、名称升降序、清空搜索、空账户新建引导、他人私密项目不可见、登录后回原视图深链 |
| P0-05 | 工作区取消常驻侧栏；48px 上层项目搜索下拉/新建/全部项目/视图/账户 + 44px 下层查询/视图工具；项目切换加载视图；当前视图 2px 前景下划线；溢出视图“更多视图”；工作区独立滚动 | 项目弹窗与双层导航高度；P0-04/05/13：无 `.sidebar`、项目下拉搜索切换、6 视图溢出菜单、当前标签可见与选中、工作区 `overflow-y:auto` |
| P0-06 | `SettingsLayout` 共用侧栏（220px，整体占满可用宽度、无最大宽限制，浅灰选中 + 左侧 2px 线）、独立 URL、返回入口、浏览器前进后退同步、未知/无权错误页、旧 `/admin` 可达入口 | P0-06/09：三类设置路由、220px 侧栏与全宽布局（无 max-width、左右贴边）、后退/前进选中同步、未知分组返回、非成员项目设置 404 无数据、旧 `/admin` 进入个人设置 |
| P0-07 | 项目设置独立页面：基本信息、字段与选项集中管理、成员、视图管理、危险操作；选项删除影响数量与替代迁移；列操作保留在视图内；失效引用进入修复面板；普通成员只读且服务端拒绝；最后 Owner 保护 | P0-07：UI 新增字段/选项、改名、删除在用选项影响计数与迁移、共享视图显示新字段、停用字段触发修复入口、Editor 无管理控件且 API 403、添加/移除成员、最后 Owner 降级/移除 409 且刷新仍 Owner |
| P0-08 | 账户头像菜单“个人设置”；主题/紧凑表格/快捷键帮助/个人工具令牌迁入；移除加宽侧栏；令牌一次性明文、关闭刷新不复现、撤销、非管理员仅本人令牌、切换账户清理敏感状态 | P0-01/02/08：无加宽侧栏、紧凑偏好刷新保持、签发/关闭/刷新/撤销、非管理员读取本人令牌且看不到他人令牌、账户切换后明文面板与上账户令牌消失 |
| P0-09 | 会话返回服务端 `isAdmin`；账户菜单仅管理员显示“系统管理”；`/api/admin/capabilities` 服务端校验；系统页仅展示真实已启用分组与账户事实并可返回工作区；项目 Owner 无入口、路由拒绝、接口 403 无敏感数据 | P0-06/09：管理员进入系统概览/返回、项目 Owner 菜单无入口、直接路由显示无权且无分组数据、直接接口 403 且无 account/groups；`tests/P3` P5 段：`isAdmin`、管理员 200、Editor 403、匿名 401 |
| P0-10 | 表格 36px 行高、横线/淡纵线、列配置与行内编辑；标题单击约 250ms 延迟、双击取消单击并进入编辑、F2 立即编辑、触屏更多操作菜单；Tab 提交并移至下一单元格；关闭详情保留查询/滚动/焦点；未提交草稿保护导航 | P0-10/19：行高与边线、单击仅打开一次详情、关闭焦点回标题、双击后 Esc 不打开详情不发写请求、F2 编辑取消、Tab 提交并移动焦点（补偿重渲染焦点）、冲突后 Enter/Tab/失焦不再请求、切视图确认保留/放弃草稿 |
| P0-11 | 约 320px 浅灰列、白色卡片、深色层次；列头圆点/名称/数量/菜单（新建、加载更多）；空列/未设置列；键盘与拖放原子移动；显式排序禁用；冲突回滚 | P0-11/12：320px 列宽与列/卡片色差、表头元素、列菜单聚焦快速添加、拖放状态变更并出现在目标列；既有 2D：键盘同列/跨列、空列/未设置列、冲突回滚、显式排序锁定 |
| P0-12 | 表格底部、看板列底与全局“新建工作项”浮层仅要求标题；列分组选项覆盖默认值、未设置列显式清空；不猜测其他属性；回车连续录入保留焦点、不自动打开详情；空白不提交、失败保留输入可重试；IME 不提交 | P0-11/12：高优先级列覆盖默认 Low、未设置列清除默认值、单次/连续创建焦点保持、无详情弹出、空白不请求、路由 500 保留输入重试、全局浮层同样验证；P5 详情段：快速添加 composition 不创建 |
| P0-13 | 搜索/筛选/排序/分组/未保存标记/保存/另存为/重置/分享；按项目与视图分离基线/内存草稿；打开关闭详情保留条件；切换/刷新丢弃；Viewer 无保存且服务端 403；分享与修复保留 | P0-04/05/13：草稿脏标记、详情关闭保持筛选、显式保存写入共享配置、切换视图与刷新丢弃、Viewer 仅临时修改且 PATCH 403；既有 2A/2C：配置修复暂停查询、跨项目隔离、分页隔离、分享仅 ID |
| P0-14 | 详情宽屏右置属性/窄屏纵排/手机全屏；前 3 个常用属性常驻、低频空属性折叠、低频非空始终可见；标题/属性失焦保存、失败保留并可重试；父子/评论/活动保留 | P0-14/15/16/19：1440 宽屏右侧、1000 纵排、390 全屏；属性常驻/折叠/展开/非空可见；父子提示与评论活动；标题与属性失焦保存、500 失败保留草稿重试；既有 2E 焦点/滚动保持 |
| P0-15 | 正文、评论、项目描述共用 Markdown 编辑器与工具栏；编写/预览切换不提交、显式保存；安全渲染标题/强调/列表/引用/高亮代码/表格/只读任务清单，禁原始 HTML、仅 HTTP(S) 链接 | `tests/unit/p5.mjs`：全部语法、代码高亮 token、任务复选框 disabled、脚本/危险链接转义；P0-14/15/16：切换预览不改请求、提交后一致、评论预览/提交/渲染、评论 XSS 不执行、工具栏与只读复选框 |
| P0-16 | Esc 关闭最内层浮层并恢复焦点；Enter/F2/Tab/Ctrl+Enter/Ctrl+S 上下文快捷键；无全局单键；Tooltip 与快捷键帮助页展示；IME 选词不提交；评论只提交一次 | P0-14/15/16：帮助页六项按键、Ctrl+Enter 单次提交、composition Ctrl+Enter 不提交、Ctrl+S 保存正文与视图草稿、Esc 关闭筛选/分享并回焦点、F2 无全局绑定、Tab 提交并移焦点、工具提示、快速添加 composition 保护 |
| P0-17 | spinner、轻提示、重试、空表保留新增行、空看板保留列、无结果重置、404/无权返回、分级确认；归档/恢复工作项直接反馈；删除视图确认；项目归档输入名称匹配；无永久删除入口；菜单 120ms/抽屉 200ms/弹窗 150ms 与减少动画 | P0-17/18：空表/空看板/无结果重置、404 与无权返回无数据、查询失败重试与延迟 spinner、取消/确认删除视图、归档/恢复工作项 toast、项目名称不匹配禁用归档确认、恢复语义、动画时长与 reduced-motion 缩短 |
| P0-18 | 1440×900、1280×720、390×844 浅/深色无外壳溢出；表格/看板内部横向滚动；窄屏工具与设置侧栏收纳；详情手机全屏；触屏显式菜单与操作可见；键盘可操作 | P0-17/18：三种视口首页/表格/看板/项目设置浅色与表格/看板深色无溢出、手机内部滚动、查询选项/视图工具菜单、设置导航、390 深色表格/看板、触屏 `hover:none` 控件可见并可编辑/列菜单聚焦；既有 2E 键盘焦点回归 |
| P0-19 | 服务端保留 `If-Match`/412 快照/SSE 授权，非对象 `NewItem.Values` 返回 400 `invalid_input`；移除旧比较面板与确认覆盖；详情标题/属性/正文与表格行内 412 保留输入、可复制、暂停提交并阻止重复提交；确认放弃后加载最新；草稿导航/关闭/刷新保护；重连保留草稿；失权关闭详情与 SSE | P3 浏览器：双窗口正文冲突保留本地草稿且无覆盖/比较/重提按钮、确认重新加载后显示最新正文；表格行内冲突后 Enter/Tab/失焦均无新请求，显式重新加载；详情关闭/切视图取消保留草稿；既有离线草稿重连回归；失权关闭打开详情与 EventSource；`tests/P3` 服务端 412 快照、授权 SSE 与非对象 `values` 类型错误通过 |

## 自动化验证结果

在仓库根目录执行（2026-12-22）：

```powershell
pnpm --dir web build
node tests/e2e/run.mjs
dotnet run --project tests/P1
dotnet run --project tests/P2
dotnet run --project tests/P3
dotnet run --project tests/P4
./tests/smoke.ps1
openspec validate --all --strict
```

```text
pnpm --dir web build -> tsc --noEmit && vite build 成功（2319 modules transformed）
node tests/e2e/run.mjs ->
  PASS P5 unit: markdown safety/formatting and view draft helpers
  PASS P0-01/02/03 design tokens, offline assets, auth init and login retry
  PASS project modal, custom status, double top navigation
  PASS P0-01/02/08 design tokens, light/dark/system themes, account isolation, personal settings and tokens
  PASS P0-06/09 settings shell, history sync, route guards, admin console and legacy entry
  PASS P0-07 project settings fields, shared options, repair entry, member controls and last-owner guard
  PASS P0-04/05/13 project home search/sort/archive, deep links, double top nav, overflow views, view drafts and viewer guard
  PASS P0-10/19 table 36px rows, delayed single click, double-click/F2 edit cancel, conflict retry block, navigation draft guard and explicit reload
  PASS P0-11/12 board columns/menu/quick create, group override, unset clear, failure retry and global overlay
  PASS P0-14/15/16/19 responsive drawer, blur save/retry, safe Markdown editor, shortcuts, IME, Ctrl+S and detail draft protection
  PASS P0-17/18 feedback states, retries, confirmations, animations, responsive shells, dark phone and touch menus
  PASS 2A view repair, query pause, cross-project isolation
  PASS 2B quick add, Escape cancel, number validation, columns, safe Markdown, focus/scroll
  PASS 2C unified query, save/reset/share, view copy, stale response isolation
  PASS 2D optional/unset columns, atomic conflict rollback, keyboard moves, explicit sort lock
  PASS 2E dual-project fixture, table/board parity, narrow reset and keyboard focus
  PASS 3A-3C login UI, comments/activity, conflict reload guard, SSE live sync, offline draft, member removal
dotnet run --project tests/P1 -> PASS 1A–1F
dotnet run --project tests/P2 -> PASS 2A / 2D
dotnet run --project tests/P3 -> PASS 3A–3D + PASS P5 admin capability guard and quick-create field overrides（含非对象 values 400 invalid_input）
dotnet run --project tests/P4 -> PASS 4A Agent access verification complete (15 groups)
./tests/smoke.ps1 -> PASS
openspec validate --all --strict -> 58 passed, 0 failed
```

## 审查修复复验（2026-12-22）

针对主代理审查的四项问题已修复并复验：

1. **本地 Inter 字体资产**：将合法分发的 `InterVariable.woff2` 与 SIL OFL 1.1 许可证 `Inter-OFL.txt` 加入 `web/public/`，`style.css` 改用 `url("/InterVariable.woff2") format("woff2")`；`tests/e2e` 增加字体与许可证 HTTP 响应校验，离线拦截外链重载通过；文档移除 `local("Inter")` 限制说明。
2. **表格冲突重提守卫与草稿导航保护**：`TableView.commitEdit` 在冲突状态（按 `cellError.conflict + itemId + column`）下拒绝 Enter/Tab/失焦等所有再次提交，且不清空冲突提示，直到点击“放弃草稿并重新加载”；`DetailDrawer`/`TableView` 向 `Workspace` 上报未提交业务草稿，新增 `useBeforeLeave` 确认、关闭详情确认与 `beforeunload` 保护；取消确认保留草稿与当前路由/视图，确认后才离开。`tests/e2e` 增加冲突后 Enter/Tab/失焦不产生新 PATCH、草稿仍保留、显式重新加载不重提、表格切视图确认及详情浏览器后退/关闭确认用例并通过。
3. **无效单元断言**：移除 `tests/unit/p5.mjs` 中的 `assert.ok(... || true)`，替换为任务清单复选框数量、disabled 只读与仅首项 checked 的有效断言；`node tests/unit/p5.mjs` 通过。
4. **非对象 `NewItem.Values` 类型错误**：服务端 `CreateItem` 对非对象 `values` 返回 400 `invalid_input` 且不创建记录；`tests/P3` 增加数组与字符串 `values` 拒绝及工作项数量不变断言并通过。

复验命令与结果：

```text
pnpm --dir web build -> 成功
node tests/unit/p5.mjs -> PASS P5 unit
dotnet run --project tests/P3 -> PASS 3A–3D + PASS P5 admin capability guard and quick-create field overrides（含非对象 values 类型错误）
node tests/e2e/run.mjs -> P5 unit 与全部 P5/P2/P3 浏览器回归通过（含冲突重提阻止、导航草稿确认、字体资产响应）
```

## 截图记录

由 `tests/e2e/run.mjs` 在真实 API + 生产构建下生成，位于 `docs/quality/p5-screenshots/`：

- 登录初始化界面：`1280x720-auth-setup-light.png`
- 项目首页：`1440x900-home-light.png`
- 表格工作区：`1440x900-table-light.png`、`390x844-table-light.png`、`390x844-table-dark.png`
- 看板工作区：`1280x720-board-light.png`、`390x844-board-light.png`、`390x844-board-dark.png`
- 详情抽屉：`1440x900-detail-light.png`、`390x844-detail-light.png`
- 项目设置侧栏：`1280x720-project-settings-light.png`

## 边界与说明

- 不涉及 P1 增强项（例如查询表达式、双向筛选同步、详情抽屉宽度偏好、全屏独立链接、相邻导航、卡片/列高级配置、归档撤销、历史筛选、项目统计/最近排序、资料编辑、用户管理、系统配置）以及架构改进提案（API v1、写入幂等、事务 Outbox 等）；沿用当前服务端契约。
- 工作项与字段按 P0-17 保持原归档/停用语义，不提供永久删除；`/admin` 旧链接保留为可达入口但不暴露令牌或系统数据。
- 本地字体为随仓库分发的 `web/public/InterVariable.woff2`（SIL OFL 1.1，许可证 `web/public/Inter-OFL.txt`），构建随 `dist` 输出，不依赖系统预装字体或外网。
- 确认框/表格/看板的交互基于可访问名称与稳定 `data-*` 属性；截图仅代表所用测试夹具与主题尺寸，完整状态断言见 `tests/e2e/run.mjs` 与 `tests/unit/p5.mjs`。
- 主代理已完成最终独立验收并分组提交；OpenSpec 已于 2026-12-22 归档。

## 主代理最终独立验收

2026-12-22：审查提出并修复字体分发、冲突重复提交、导航草稿保护、无效断言和创建字段类型校验；最终独立执行前端构建、完整浏览器回归（退出码 0）、P3 新增契约测试、冒烟测试与 OpenSpec 严格校验全部通过。P1～P4 全套亦已独立执行通过。19 项提案共 114/114 个任务完成，规格校验 58/58。检查桌面、手机深色与详情截图，截图禁用过渡动画后重新生成。

## P0-06 后续：设置页外壳全宽

2026-12-22：设置页外壳改为占满可用宽度，移除最大宽限制与居中留白，个人设置、项目设置、系统管理三类页面同时生效；设置页内错误态占满内容列，系统管理的加载态与无权态整页铺满。浏览器实测 1280×720 与 1440×900 外壳宽度等于视口宽度、左侧贴边（内容列 996px / 1156px），390×844 无横向溢出；前端构建退出码 0，浏览器回归退出码 0（含 `PASS P0-06/09 settings shell`），`openspec validate --all --strict` 57/57 通过。提案与材料见 [归档目录](../../openspec/changes/archive/2026-12-22-p5-p0-settings-full-width/)，任务 6/6 完成。


## P1-05：相邻工作项导航

2026-12-22：详情提供上一条/下一条，按当前视图展示顺序复用分组分页游标，跨页追加去重；跨分组向前导航先补齐前组尾页。导航复用路由业务草稿保护，确认前保留原详情；切换目标重新请求详情，失权或请求失败清除旧详情。

验证：`pnpm --dir web build`、`openspec validate --all --strict`（57/57）、`dotnet run --project tests/P1`、P2、P3 均通过。完整浏览器回归通过；新增 P1-05 用例覆盖跨页首项、往返无跳过、游标及查询参数连续、结果首尾禁用、403 清除旧详情，并追加正文草稿取消/确认导航检查。响应式详情回归覆盖 1440×900、390×844，截图见 [桌面详情](p5-screenshots/1440x900-detail-light.png)、[手机详情](p5-screenshots/390x844-detail-light.png)；已检查手机截图按钮完整可见。

P1-05 已于 2026-12-22 归档，6/6 任务完成，主规格 `item-navigation` 已同步；材料见 [归档目录](../../openspec/changes/archive/2026-12-22-p5-p1-item-navigation/)。

## 归档快捷撤销（P1-09）

2026-12-22：归档轻提示提供 10 秒「撤销」，复用公共 ToastHost。工作区持有归档响应快照，使用该编号及版本调用恢复接口，防重复提交，完成后按当前查询重载。关闭详情仍可撤销，离开工作区清理提示。失败提示刷新并重查，不重提最新版本或强制覆盖。

验证：`pnpm --dir web build`、`openspec validate --all --strict`（57/57）、`dotnet run --project tests/P2`、`dotnet run --project tests/P3` 均通过。完整 `node tests/e2e/run.mjs` 回归通过；新增用例覆盖归档响应 If-Match、关闭详情后撤销、单次恢复及按钮禁用、原编号保留、真实服务端 412 冲突、模拟 403 恢复拒绝。补充当前筛选变化后再次运行完整浏览器套件，退出码 0。P3 覆盖真实授权及撤销成员访问。沿用现有恢复接口，无服务端契约修改。

响应式和主题沿用完整浏览器套件检查（1440×900、1280×720、390×844、浅/深色及减少动画）；本项未新增独立截图。现有截图位于 `docs/quality/p5-screenshots/`。

P1-09 已于 2026-12-22 归档，6/6 任务完成，主规格 archive-undo 已同步；材料见 [归档目录](../../openspec/changes/archive/2026-12-22-p5-p1-archive-undo/)。


## P1-13：系统用户管理

2026-12-22：新增管理员账户列表及用户名/显示名搜索，列表仅返回 ID、用户名、显示名；复用创建账户接口和初始化管理员身份。全局账户与项目成员分别管理，创建不授予项目权限。用户名重复返回可修正提示，同显示名可创建；密码发出请求后立即清空，不回显、不写浏览器存储。

验证：`pnpm --dir web build` 通过，`dotnet run --project tests/P3` 通过，`openspec validate --all --strict` 57/57 通过。完整浏览器回归通过；新增用例验证成功/重复提交后清空密码、响应与页面不含密码、搜索唯一新账户、本地/会话存储无密码。P3 验证普通账户拒绝枚举与创建、同显示名搜索、新账户用初始密码直接登录且无项目成员关系。

页面检查覆盖 1440×900、1280×720、390×844 的浅色与深色，无横向溢出；已查看手机深色截图，表单和创建按钮完整可见。截图：`p5-screenshots/p1-users-{1440|1280|390}-{light|dark}.png`。执行日志位于 `.artifacts/user-management-{p3,spec,e2e-final}.log`。

P1-13 已于 2026-12-22 归档，8/8 任务完成，主规格 `user-management` 已同步；材料见 [归档目录](../../openspec/changes/archive/2026-12-22-p5-p1-user-management/)。
