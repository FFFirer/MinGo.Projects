# P5 前端设计与功能实施计划

[提案索引](proposals.md) · 2026-12-22 · P0-01–P0-19 已实施、验收并归档，验收见 [P5 验证记录](../quality/p5-verification.md) 与 [P5 使用说明](../guides/p5-ui.md)

按功能独立提案、实现、验收和归档。P0 共 19 项（另含 1 项 P0-06 后续调整），P1 共 14 项，均纳入实施计划。这里的优先级编号与仓库历史测试套件 P1–P4 分开使用。原 P5A–F 阶段包已拆分，以下清单是唯一任务入口。

## P0 核心改造

| 编号 | 功能提案 | 前置 | 实施材料 |
|---|---|---|---|
| P0-01 | [设计系统与公共组件](../../openspec/changes/archive/2026-12-22-p5-p0-design-system/proposal.md) | 无 | [设计](../../openspec/changes/archive/2026-12-22-p5-p0-design-system/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p5-p0-design-system/specs/design-system/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p5-p0-design-system/tasks.md) |
| P0-02 | [主题与偏好](../../openspec/changes/archive/2026-12-22-p5-p0-theme-switching/proposal.md) | P0-01 | [设计](../../openspec/changes/archive/2026-12-22-p5-p0-theme-switching/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p5-p0-theme-switching/specs/theme-switching/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p5-p0-theme-switching/tasks.md) |
| P0-03 | [登录与初始化](../../openspec/changes/archive/2026-12-22-p5-p0-auth-screens/proposal.md) | P0-02 | [设计](../../openspec/changes/archive/2026-12-22-p5-p0-auth-screens/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p5-p0-auth-screens/specs/auth-screens/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p5-p0-auth-screens/tasks.md) |
| P0-04 | [项目列表首页](../../openspec/changes/archive/2026-12-22-p5-p0-project-home/proposal.md) | P0-03 | [设计](../../openspec/changes/archive/2026-12-22-p5-p0-project-home/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p5-p0-project-home/specs/project-home/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p5-p0-project-home/tasks.md) |
| P0-05 | [顶部导航与项目切换](../../openspec/changes/archive/2026-12-22-p5-p0-workspace-navigation/proposal.md) | P0-04 | [设计](../../openspec/changes/archive/2026-12-22-p5-p0-workspace-navigation/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p5-p0-workspace-navigation/specs/workspace-navigation/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p5-p0-workspace-navigation/tasks.md) |
| P0-06 | [设置侧栏与路由](../../openspec/changes/archive/2026-12-22-p5-p0-settings-shell/proposal.md) | P0-05 | [设计](../../openspec/changes/archive/2026-12-22-p5-p0-settings-shell/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p5-p0-settings-shell/specs/settings-shell/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p5-p0-settings-shell/tasks.md) |
| P0-07 | [项目设置与字段集中管理](../../openspec/changes/archive/2026-12-22-p5-p0-project-settings/proposal.md) | P0-06 | [设计](../../openspec/changes/archive/2026-12-22-p5-p0-project-settings/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p5-p0-project-settings/specs/project-settings/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p5-p0-project-settings/tasks.md) |
| P0-08 | [个人设置与工具令牌](../../openspec/changes/archive/2026-12-22-p5-p0-personal-settings/proposal.md) | P0-06 | [设计](../../openspec/changes/archive/2026-12-22-p5-p0-personal-settings/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p5-p0-personal-settings/specs/personal-settings/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p5-p0-personal-settings/tasks.md) |
| P0-09 | [系统管理入口与授权](../../openspec/changes/archive/2026-12-22-p5-p0-admin-console/proposal.md) | P0-06 | [设计](../../openspec/changes/archive/2026-12-22-p5-p0-admin-console/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p5-p0-admin-console/specs/admin-console/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p5-p0-admin-console/tasks.md) |
| P0-10 | [轻量表格与行内编辑](../../openspec/changes/archive/2026-12-22-p5-p0-table-workspace/proposal.md) | P0-05 | [设计](../../openspec/changes/archive/2026-12-22-p5-p0-table-workspace/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p5-p0-table-workspace/specs/table-workspace/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p5-p0-table-workspace/tasks.md) |
| P0-11 | [看板布局与移动](../../openspec/changes/archive/2026-12-22-p5-p0-board-workspace/proposal.md) | P0-05 | [设计](../../openspec/changes/archive/2026-12-22-p5-p0-board-workspace/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p5-p0-board-workspace/specs/board-workspace/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p5-p0-board-workspace/tasks.md) |
| P0-12 | [仅标题快速创建](../../openspec/changes/archive/2026-12-22-p5-p0-quick-create/proposal.md) | P0-10、P0-11 | [设计](../../openspec/changes/archive/2026-12-22-p5-p0-quick-create/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p5-p0-quick-create/specs/quick-create/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p5-p0-quick-create/tasks.md) |
| P0-13 | [共享视图与临时调整](../../openspec/changes/archive/2026-12-22-p5-p0-view-drafts/proposal.md) | P0-05 | [设计](../../openspec/changes/archive/2026-12-22-p5-p0-view-drafts/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p5-p0-view-drafts/specs/view-drafts/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p5-p0-view-drafts/tasks.md) |
| P0-14 | [自适应详情与属性编辑](../../openspec/changes/archive/2026-12-22-p5-p0-detail-drawer/proposal.md) | P0-13 | [设计](../../openspec/changes/archive/2026-12-22-p5-p0-detail-drawer/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p5-p0-detail-drawer/specs/detail-drawer/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p5-p0-detail-drawer/tasks.md) |
| P0-15 | [Markdown 编写与预览](../../openspec/changes/archive/2026-12-22-p5-p0-markdown-editor/proposal.md) | P0-14 | [设计](../../openspec/changes/archive/2026-12-22-p5-p0-markdown-editor/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p5-p0-markdown-editor/specs/markdown-editor/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p5-p0-markdown-editor/tasks.md) |
| P0-16 | [基础快捷键与帮助](../../openspec/changes/archive/2026-12-22-p5-p0-keyboard-controls/proposal.md) | P0-08、P0-14、P0-15 | [设计](../../openspec/changes/archive/2026-12-22-p5-p0-keyboard-controls/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p5-p0-keyboard-controls/specs/keyboard-controls/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p5-p0-keyboard-controls/tasks.md) |
| P0-17 | [操作反馈与空状态](../../openspec/changes/archive/2026-12-22-p5-p0-interaction-feedback/proposal.md) | P0-01 | [设计](../../openspec/changes/archive/2026-12-22-p5-p0-interaction-feedback/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p5-p0-interaction-feedback/specs/interaction-feedback/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p5-p0-interaction-feedback/tasks.md) |
| P0-18 | [全站基础响应式适配](../../openspec/changes/archive/2026-12-22-p5-p0-responsive-layout/proposal.md) | P0-07、P0-08、P0-09、P0-10、P0-11、P0-14、P0-17 | [设计](../../openspec/changes/archive/2026-12-22-p5-p0-responsive-layout/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p5-p0-responsive-layout/specs/responsive-layout/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p5-p0-responsive-layout/tasks.md) |
| P0-19 | [版本冲突与草稿保护](../../openspec/changes/archive/2026-12-22-p5-p0-conflict-reload/proposal.md) | P0-14 | [设计](../../openspec/changes/archive/2026-12-22-p5-p0-conflict-reload/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p5-p0-conflict-reload/specs/live-updates/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p5-p0-conflict-reload/tasks.md) |
| P0-06 后续 | [设置页外壳全宽](../../openspec/changes/archive/2026-12-22-p5-p0-settings-full-width/proposal.md) | P0-06 | [设计](../../openspec/changes/archive/2026-12-22-p5-p0-settings-full-width/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p5-p0-settings-full-width/specs/settings-shell/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p5-p0-settings-full-width/tasks.md) |

## P1 增强功能

沿用访谈编号 01–14。P1-12 至 P1-14 首版范围已确认，分别为编辑本人显示名、浏览与检索账户及创建普通账户、配置实例显示名称并恢复默认。系统管理沿用初始化管理员身份，项目 Owner 无额外全局权限。

- P1-12 历史评论和活动按账户 ID 读取最新显示名。
- P1-13 管理员设置初始密码并线下交付，提交后不再展示。首版不增加首次登录强制改密。
- P1-14 自定义实例名仅登录后显示。登录页和未登录标签页标题均使用 MinGo Projects。

| 编号 | 功能提案 | 前置 | 实施材料 |
|---|---|---|---|
| P1-01 | [查询表达式与自动补全](../../openspec/changes/p5-p1-query-expression/proposal.md) | P0-13 | [设计](../../openspec/changes/p5-p1-query-expression/design.md) · [规格](../../openspec/changes/p5-p1-query-expression/specs/query-expression/spec.md) · [任务](../../openspec/changes/p5-p1-query-expression/tasks.md) |
| P1-02 | [筛选条件双向同步](../../openspec/changes/p5-p1-filter-sync/proposal.md) | P1-01 | [设计](../../openspec/changes/p5-p1-filter-sync/design.md) · [规格](../../openspec/changes/p5-p1-filter-sync/specs/filter-sync/spec.md) · [任务](../../openspec/changes/p5-p1-filter-sync/tasks.md) |
| P1-03 | [详情抽屉调宽与记忆](../../openspec/changes/p5-p1-drawer-sizing/proposal.md) | P0-14 | [设计](../../openspec/changes/p5-p1-drawer-sizing/design.md) · [规格](../../openspec/changes/p5-p1-drawer-sizing/specs/drawer-sizing/spec.md) · [任务](../../openspec/changes/p5-p1-drawer-sizing/tasks.md) |
| P1-04 | [全屏详情与独立链接](../../openspec/changes/p5-p1-fullscreen-link/proposal.md) | P0-14 | [设计](../../openspec/changes/p5-p1-fullscreen-link/design.md) · [规格](../../openspec/changes/p5-p1-fullscreen-link/specs/fullscreen-link/spec.md) · [任务](../../openspec/changes/p5-p1-fullscreen-link/tasks.md) |
| P1-05 | [相邻工作项导航](../../openspec/changes/archive/2026-12-22-p5-p1-item-navigation/proposal.md) | P0-14、P0-13 | [设计](../../openspec/changes/archive/2026-12-22-p5-p1-item-navigation/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p5-p1-item-navigation/specs/item-navigation/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p5-p1-item-navigation/tasks.md) |
| P1-06 | [看板卡片展示配置](../../openspec/changes/p5-p1-card-content/proposal.md) | P0-11、P0-13 | [设计](../../openspec/changes/p5-p1-card-content/design.md) · [规格](../../openspec/changes/p5-p1-card-content/specs/card-content/spec.md) · [任务](../../openspec/changes/p5-p1-card-content/tasks.md) |
| P1-07 | [看板列折叠与隐藏](../../openspec/changes/p5-p1-board-columns/proposal.md) | P0-11、P0-13 | [设计](../../openspec/changes/p5-p1-board-columns/design.md) · [规格](../../openspec/changes/p5-p1-board-columns/specs/board-columns/spec.md) · [任务](../../openspec/changes/p5-p1-board-columns/tasks.md) |
| P1-08 | [表格列拖动与调宽](../../openspec/changes/p5-p1-table-columns/proposal.md) | P0-10、P0-13 | [设计](../../openspec/changes/p5-p1-table-columns/design.md) · [规格](../../openspec/changes/p5-p1-table-columns/specs/table-columns/spec.md) · [任务](../../openspec/changes/p5-p1-table-columns/tasks.md) |
| P1-09 | [归档快捷撤销](../../openspec/changes/archive/2026-12-22-p5-p1-archive-undo/proposal.md) | P0-17、P0-19 | [设计](../../openspec/changes/archive/2026-12-22-p5-p1-archive-undo/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p5-p1-archive-undo/specs/archive-undo/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p5-p1-archive-undo/tasks.md) |
| P1-10 | [评论与活动时间线筛选](../../openspec/changes/p5-p1-history-filter/proposal.md) | P0-14 | [设计](../../openspec/changes/p5-p1-history-filter/design.md) · [规格](../../openspec/changes/p5-p1-history-filter/specs/history-filter/spec.md) · [任务](../../openspec/changes/p5-p1-history-filter/tasks.md) |
| P1-11 | [项目统计与最近更新排序](../../openspec/changes/p5-p1-project-metrics/proposal.md) | P0-04 | [设计](../../openspec/changes/p5-p1-project-metrics/design.md) · [规格](../../openspec/changes/p5-p1-project-metrics/specs/project-metrics/spec.md) · [任务](../../openspec/changes/p5-p1-project-metrics/tasks.md) |
| P1-12 | [个人资料编辑](../../openspec/changes/p5-p1-profile-edit/proposal.md) | P0-08 | [设计](../../openspec/changes/p5-p1-profile-edit/design.md) · [规格](../../openspec/changes/p5-p1-profile-edit/specs/profile-edit/spec.md) · [任务](../../openspec/changes/p5-p1-profile-edit/tasks.md) |
| P1-13 | [系统用户管理](../../openspec/changes/archive/2026-12-22-p5-p1-user-management/proposal.md) | P0-09 | [设计](../../openspec/changes/archive/2026-12-22-p5-p1-user-management/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p5-p1-user-management/specs/user-management/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p5-p1-user-management/tasks.md) |
| P1-14 | [系统配置管理](../../openspec/changes/p5-p1-system-config/proposal.md) | P0-09 | [设计](../../openspec/changes/p5-p1-system-config/design.md) · [规格](../../openspec/changes/p5-p1-system-config/specs/system-config/spec.md) · [任务](../../openspec/changes/p5-p1-system-config/tasks.md) |

## 建议实施顺序

各批次只表达顺序，不再建立重复的阶段任务。表中前置编号用于判断单个变更是否可开始。

1. 设计基线与身份入口。P0-01 → 02 → 03，公共反馈 17 可在 01 完成后启动。保留 SolidJS 2.0.5、DaisyUI 5 和 Tailwind CSS 4，建立基础控件、业务组件、交互状态及中文使用规范。
2. 导航与设置。P0-04 → 05 → 06，再完成 07、08、09。协调 P4A 的令牌测试，旧入口保持可达。设置页用侧栏，项目工作区仅使用顶部导航。
3. 工作区。P0-10、11、13，接续 12 和 14。保留已有列配置、卡片字段与工作项链接。与 isolate-view-order 联调手动排序，临时配置不写个人存储。
4. 编辑与全站回归。P0-15、16、18、19。冲突按 live-updates 增量规范替换旧比较面板，同步更新 README 和协作指南。手机基础全屏随 P0，桌面全屏独立链接见 P1-04。
5. 查询和浏览。P1-01 → 02，再完成 03、04、05。表达式与可视化条件先验证往返等价，再联调分页和历史导航。
6. 视图与协作。P1-06 至 11。协调 ViewConfig 默认值、旧数据读取、API 版本与权限检查，先交付服务端兼容读取能力，再开放新增界面。
7. 资料与管理。P1-12 至 14。个人设置和系统管理分别验收，覆盖普通账户、项目 Owner 和全局管理员。

## 跨提案联调

表中前置用于启动开发。以下场景在相关变更合并时由后合入方回归，架构变更尚未上线时沿用当前服务端契约。

| 涉及提案 | 联合验收 |
|---|---|
| P0-01、02、05、06、18 与所有页面 | 复用语义变量和公共控件。工作区使用双层顶栏，三类设置共用侧栏组件，各自维护菜单与路由。深色下选中线随前景色反转。手机全屏覆盖桌面抽屉宽度，不改写 P1-03 偏好。 |
| P0-06、08、09 与 4A、P1-12 至 14 | 旧管理页的本人令牌入口指向个人设置，普通账户仍可访问。系统管理单独校验 IsAdmin。保留浏览器深链不要求保留旧 REST 路由。 |
| P0-07、11、12 与状态语义分类 | 状态选项维护保留语义分类，分组使用稳定 ID。未设置列只对可选字段允许清空，必需状态不得写空。 |
| P0-10、11、13 与视图独立排序、P1-01 至 08 | 查询和移动使用相同视图上下文。切换视图、条件或顺序版本后废弃旧游标。跨列字段变化全局可见，手动位置仅影响当前视图。列宽、卡片字段、隐藏和折叠均随视图草稿显式保存，分享链接不携带草稿。 |
| P0-12、14 至 17 与写入幂等、事务性 Outbox | 创建工作项或评论时，同一次提交超时重试复用幂等键，新建下一条即使同名也换键。检查只产生一次业务写入、活动和对应事件，重复投递不重复显示。 |
| P0-19 与 API 版本、P1-05、09 | v1 切换时同步迁移 Web 请求和 SSE。版本冲突的 412 保留授权快照 current。失焦、快捷键、相邻导航和重连均不得绕过草稿保护。切换视图可丢弃临时展示配置，未提交业务输入仍须保护。归档撤销失败重新查询，禁止强制覆盖。 |
| P1-11 与 4D | 首页先交付授权项目计数和最近更新排序。后续聚合评估复用同一统计口径，核对统一查询结果。 |

## 验收与回退

每个功能单独提交，先扩展对应测试，再实现和逐项勾选任务。建议以 1440×900、1280×720、390×844 检查浅色与深色，另测跟随系统、减少动画、仅键盘和触屏操作。页面外壳无横向溢出，工作区允许内部滚动。检查空数据、无匹配、失败重试和只读角色。将实际结果与截图路径记入 docs/quality 对应阶段记录。

在仓库根目录执行以下检查，先按 README 安装锁定依赖。每项执行构建、浏览器回归和规格校验。身份与权限加跑 P3，令牌加跑 P4，表格与看板加跑 P2，查询加跑 P1/P2。P0 和 P1 发布前各跑全套。

```powershell
pnpm --dir web build
node tests/e2e/run.mjs
openspec validate --all --strict
dotnet run --project tests/P1
dotnet run --project tests/P2
dotnet run --project tests/P3
dotnet run --project tests/P4
```

若授权、数据一致性、草稿保护或核心导航回归，暂停依赖阶段，回退对应功能界面提交并重跑受影响流程。涉及服务端时先回退界面，保留兼容读取和用户数据。通过验收后再归档对应变更，更新索引与验证记录。

## 后续储备

图片和附件、成员提及、工作项引用、可勾选清单、骨架屏、手机专用布局及命令面板另行提案。延续手动冲突恢复，暂不引入自动合并。
