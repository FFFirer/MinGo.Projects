# MinGo Projects

面向个人和小团队的自托管项目管理应用。项目定义字段，表格与看板共享工作项。工程独立于 Wayfinder，无旧库依赖。

- [产品设计和 12 组需求](docs/design/product.md)
- [分阶段路线图与验收条件](docs/plan/roadmap.md)
- [OpenSpec 提案索引](docs/plan/proposals.md)
- [P1 验证与需求覆盖记录](docs/quality/p1-verification.md)
- P1 使用说明：[项目生命周期](docs/guides/project-lifecycle.md) · [工作项生命周期](docs/guides/work-item-lifecycle.md) · [字段定义](docs/guides/field-definitions.md) · [类型化字段读写](docs/guides/typed-field-values.md) · [统一查询](docs/guides/project-query.md) · [MCP 工具契约](docs/guides/mcp-contract.md)
- [原始设计对话](https://chatgpt.com/share/6b25568c-997c-83ee-9e17-096d838fb68f)

## 运行本地原型

使用 .NET 10 SDK 或已安装 .NET 10 运行时的兼容 SDK、Node.js 24、pnpm 11.9。两个终端分别在仓库根目录执行。

```powershell
dotnet run --project server -- --environment Development --urls http://127.0.0.1:5088
```

```powershell
Set-Location web
pnpm install --frozen-lockfile
pnpm dev
```

打开 Vite 输出的本地地址。开发环境自动迁移 server/projects.db。当前未接入认证与公开 MCP 传输，写入已要求 `If-Match` 并返回 412/428 冲突保护；仅在本机使用，不要暴露到公网。

新建项目时展开“自定义状态”，填入“选题，撰写，校对，上线”。添加工作项，切换状态，在看板核对分列。刷新后项目和工作项保留，视图与搜索暂不保存。

## 验证

```powershell
dotnet run --project tests/P1
./tests/smoke.ps1
pnpm --dir web build
openspec validate --changes --strict
```

`tests/P1` 使用临时 SQLite 库覆盖 P1 的迁移升级与恢复、生命周期、并发版本、字段与选项回滚、类型化值、统一查询与游标分页以及 MCP 进程内契约，结果记录见 [P1 验证记录](docs/quality/p1-verification.md)。`tests/smoke.ps1` 使用独立进程验证初始迁移、默认状态、更新回读和项目隔离；前端构建包含 TypeScript 检查。
