# MinGo Projects

面向个人和小团队的自托管项目管理应用。项目定义字段，表格与看板共享工作项。工程独立于 Wayfinder，无旧库依赖。

- [产品设计和 12 组需求](docs/design/product.md)
- [分阶段路线图与验收条件](docs/plan/roadmap.md)
- [OpenSpec 提案索引](docs/plan/proposals.md)
- [P1 验证记录](docs/quality/p1-verification.md) · [P2 验证记录](docs/quality/p2-verification.md) · [P3 验证记录](docs/quality/p3-verification.md)
- P1 使用说明：[项目生命周期](docs/guides/project-lifecycle.md) · [工作项生命周期](docs/guides/work-item-lifecycle.md) · [字段定义](docs/guides/field-definitions.md) · [类型化字段读写](docs/guides/typed-field-values.md) · [统一查询](docs/guides/project-query.md) · [MCP 工具契约](docs/guides/mcp-contract.md)
- P2 使用说明：[视图与导航](docs/guides/saved-views.md) · [表格与详情](docs/guides/table-editing.md) · [查询工具栏](docs/guides/query-toolbar.md) · [看板移动](docs/guides/board-moves.md) · [体验回归](docs/guides/experience-regression.md)
- P3 使用说明：[身份与授权](docs/guides/project-access.md) · [协作记录](docs/guides/collaboration-history.md) · [多端一致性](docs/guides/live-updates.md) · [自托管发布](docs/guides/self-hosting.md)
- P4 使用说明：[Agent 与 CLI 接入](docs/guides/agent-access.md) · [外部事件](docs/guides/external-events.md) · [日期路线图](docs/guides/timeline-view.md) · [可选能力评估](docs/guides/extension-evaluation.md) · [P4A 验证记录](docs/quality/p4a-verification.md) · [P4B 验证记录](docs/quality/p4b-verification.md) · [P4C 验证记录](docs/quality/p4c-verification.md) · [P4D 评估报告](docs/quality/p4d-extension-evaluation.md)
- P5 使用说明：[P0 界面与交互（P0-01–P0-19）](docs/guides/p5-ui.md) · [P5 验证记录](docs/quality/p5-verification.md)
- [原始设计对话](https://chatgpt.com/share/6b25568c-997c-83ee-9e17-096d838fb68f)

## 运行本地原型

使用 .NET 10 SDK 或已安装 .NET 10 运行时的兼容 SDK、Node.js 24、pnpm 11.9。在仓库根目录执行。Development 环境下后端会自动启动 Vite，首次运行或依赖变更后先安装前端依赖。

```powershell
pnpm --dir web install --frozen-lockfile
dotnet run --project server
```

本地端口固定：后端 `http://127.0.0.1:5088`，前端 `http://127.0.0.1:5173`，浏览器打开前端地址即可，Vite 负责把 `/api` 代理到后端。代理必须保留浏览器的 Host 头（`changeOrigin: false`），否则后端会把 `/api` 写请求判为跨源并返回 403 `invalid_origin`（界面提示“请求来源无效。”）。端口被占用时不做静默顺延：先在 PowerShell 设置 `$env:MINGO_API_URL = "http://127.0.0.1:5090"`，再用 `dotnet run --project server -- --urls http://127.0.0.1:5090` 启动。如需手动启动前端，给后端传入 `--Vite:Server:AutoRun=false`。开发环境自动迁移 server/projects.db。首次打开会进入“初始化首位管理员”页面，创建首位 Owner 后存量项目自动归属该账户；之后登录即可使用。受保护 API 需要登录会话，写入仍需 `If-Match` 并返回 412/428 冲突保护；412 保留当前工作项快照，P5 客户端不再展示比较面板或原地重提，而是保留本地输入并可复制，确认放弃输入后重新加载最新版本。外部调用入口 `POST /mcp` 使用绑定签发账户的个人工具令牌（在账户菜单“个人设置 → 个人工具令牌”中通过浏览器会话签发/撤销，权限等同于该账户自身的当前项目权限，明文仅展示一次）；令牌不用于浏览器 `/api`，详情与 CLI 用法见 [Agent 与 CLI 接入](docs/guides/agent-access.md)。全局管理员在账户菜单另有“系统管理”（`/settings/system/*`），项目成员/字段/视图设置在 `/projects/{projectId}/settings/*`。

P5 P0 改造后的入口：根路径展示可搜索、可排序、可显示归档的项目列表；工作区采用 48px + 44px 固定双层顶部导航（项目切换下拉、新建工作项、全部项目、视图标签、账户/查询/视图工具），无常驻项目侧栏。新建项目时展开“自定义状态”，填入“选题，撰写，校对，上线”。表格默认 36px 行高，支持快速添加、单击延迟/双击/F2/触屏菜单行内编辑、列显隐/宽度、共享视图草稿保存/另存为/重置/分享、路由级草稿隔离与用户菜单中的快捷键帮助；看板使用约 320px 浅灰列、列头圆点/数量/菜单和列底仅标题快速创建，可拖动或键盘移动；详情抽屉在宽屏将属性置于右侧、窄屏纵排、手机全屏，支持失焦保存、Markdown 安全编写/预览和评论。主题提供浅色/深色/跟随系统并按账户记忆。其他成员提交后可经 SSE 看到刷新提示并保留本地草稿；权限被移除时会话、事件连接与详情一并关闭。

## 自托管

```powershell
docker compose up -d --build
```

同源页面与 API 默认位于 `http://localhost:8080`，`/health` 检查数据库与迁移状态。升级由 `migrate` 服务先执行迁移，失败不会启动应用；数据与数据保护密钥保存在 `mingo-data` 卷。备份恢复与版本回退步骤见 [自托管发布使用说明](docs/guides/self-hosting.md)。

## 验证

```powershell
dotnet run --project tests/P1
dotnet run --project tests/P2
dotnet run --project tests/P3
dotnet run --project tests/P4
dotnet run --project tests/P4B
dotnet run --project tests/P4C
dotnet run --project tests/P4D
pnpm --dir web build
node tests/e2e/run.mjs
./tests/smoke.ps1
openspec validate --all --strict
```

`tests/P1` 覆盖数据核心、迁移升级与恢复、生命周期、并发版本、字段与选项回滚、类型化值、统一查询/游标分页及 MCP 进程内契约；`tests/P2` 覆盖视图迁移与保护、配置修复、看板移动与 Rank/冲突原子性；`tests/P3` 覆盖首位 Owner 初始化与登录注销、角色矩阵与最后 Owner 并发保护、User 字段、评论/父子/活动事务、SSE 授权与移除、412 当前快照、服务端 `isAdmin`/`/api/v1/admin/capabilities` 授权与快速创建字段覆盖、备份恢复/密钥持久化/健康检查/迁移门禁。`tests/P4` 覆盖账户绑定工具令牌签发/撤销与摘要存储、真实 MCP Streamable HTTP 与 Cookie 隔离、按账户成员资格与角色的发现/执行权限（只读、降权、跨项目、移除、归档）、全部 14 个工作项协作/编辑/移动/归档工具、CLI 安全凭据输入/JSON/非零错误码、调用审计与日志脱敏，以及令牌/审计存储迁移与备份恢复。`tests/P4B` 覆盖外部事件签名/时间窗/回环拒绝、出站投递退避重试与失败记录、GitHub Issues 显式映射与幂等写入、外部运行引用与状态不变、迁移/外键/备份恢复；`tests/P4C` 覆盖日期路线图映射校验、统一查询投影、禁用字段修复和版本化日期更新；`tests/P4D` 仅运行隔离可执行评估样例（配置模板重映射、迭代边界、统计与查询一致性、自动化循环保护），不产品化候选功能。`tests/unit/p5.mjs`（由 e2e 先运行）验证 Markdown 安全渲染、视图草稿辅助函数及路线图日期投影辅助函数。`tests/e2e/run.mjs` 使用临时库启动真实 API 与生产前端，按可访问名称覆盖 P2/P3 浏览器流程（登录页、评论、冲突保留输入与确认重新加载、实时同步、离线草稿等）、P4A 个人设置中的令牌签发/一次性明文关闭与撤销、P4B 外部事件设置与详情抽屉运行引用、P4C 日期路线图创建/异常/改期同步，以及 P5 P0-01–P0-19 的全部交互、设置、权限、空状态、响应式与主题回归。结果分别记录在 [P1](docs/quality/p1-verification.md)、[P2](docs/quality/p2-verification.md)、[P3](docs/quality/p3-verification.md)、[P4](docs/quality/p4a-verification.md)、[P4B](docs/quality/p4b-verification.md)、[P4C](docs/quality/p4c-verification.md)、[P4D](docs/quality/p4d-extension-evaluation.md)、[P5](docs/quality/p5-verification.md) 验证记录。`tests/smoke.ps1` 使用独立进程验证初始化、默认状态、更新回读和项目隔离；前端构建包含 TypeScript 检查。CI 流水线定义在 `.github/workflows/ci.yml`。

应用层按请求注册 `ProjectService`（项目与成员）、`FieldService`（字段）、`ItemService`（工作项、移动与协作）、`QueryService`（查询与视图）、`IdentityService`（账户与工具令牌）和 `IntegrationService`（外部集成）。REST 与 MCP 直接注入对应服务；`ProjectAccess` 统一检查账户当前权限，各服务显式共享同一 scoped `ProjectsDb` 和 `CurrentUser`。`ApplicationRules` 仅提供共享规则、映射和写事务基础设施，不注册为应用入口。顶层写用例通过 `Write` 一次保存并提交字段、排序、活动和出站投递记录，成功事件仅在提交后发布；内部辅助规则不独立提交。未启用的写幂等能力不在本次变更中引入。

`tests/P4/ModuleChecks.cs` 验证模块 scoped 解析、旧门面移除及应用层方法参数不依赖传输类型，并在保存完成但提交前注入异常，检查移动完整回滚且不发布成功事件；P4 同时比较同一账户经 REST 与 MCP 移动的成功、版本冲突和无权契约。
