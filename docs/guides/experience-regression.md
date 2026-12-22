# 体验回归使用说明

对应变更 [2E 体验回归](../../openspec/changes/archive/2026-12-19-p2e-experience-regression/proposal.md)、需求 R01–R07。

## 运行方式

浏览器回归脚本位于 `tests/e2e/run.mjs`，每次使用临时 SQLite 文件启动真实 ASP.NET Core API，并用 Node 静态服务器托管 `web/dist` 生产构建（同源代理 `/api`），不接触本地开发数据库。

```powershell
pnpm --dir web build
node tests/e2e/run.mjs
```

脚本依赖 Playwright 与 Chromium。当前环境优先使用 `@playwright/cli` 全局包和已安装的 Chromium；如使用其他环境，可设置 `CHROME_PATH` 指向 Chrome/Chromium 可执行文件，或将 `playwright` 安装到项目可解析位置。脚本在启动前自动执行 `dotnet build server`。

## 断言范围

- **双项目夹具与 P2 回归**：研发与内容使用不同状态集合和同名工作项，核对项目隔离、归档隐藏/归档查询可见、恢复后编号不变；表格、状态看板、优先级看板与等价查询返回相同工作项 ID 集合；390px 视口无页面级横向溢出，筛选无结果可重置，键盘打开/关闭详情后焦点回到触发控件。
- **P2 其他验收**：视图配置修复与查询暂停、跨项目视图隔离、快速添加单次创建、Esc 取消无请求、数字字段校验与草稿保留、安全 Markdown、列与卡片配置持久化、保存/重置/分享、分页加载与旧响应隔离、可选字段空列/未设置列、看板冲突回滚与显式排序锁定。
- **P5 P0 回归**：设计 tokens/离线资源、登录初始化与失败重试、项目首页搜索排序归档、双层顶部导航与溢出视图、设置侧栏与路由守卫、项目字段与选项迁移、个人令牌与账户切换、表格行距/双击/F2/触屏菜单、看板列宽/菜单/拖放/列底快速创建、共享视图草稿与 Viewer 权限、自适应详情失焦保存与重试、Markdown 安全预览与只读任务清单、快捷键与输入法保护、空状态/确认/重试/动画、三种视口与深浅主题响应式，以及冲突保留输入和确认重新加载。

## 失败诊断

测试失败时在 `tests/e2e/artifacts/` 保存失败截图和 Playwright trace 文件（已加入 `.gitignore`）。可使用 Playwright trace viewer 查看网络、DOM 快照与操作步骤；等待异步结果使用可观察的 DOM/响应条件，避免固定长延迟。测试用可访问名称（`aria-label`、按钮文字、role）定位控件，数据断言使用稳定的 `data-item-id` / `data-group` 属性。
