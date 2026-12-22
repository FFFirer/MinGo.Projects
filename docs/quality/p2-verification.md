# P2 验证与需求覆盖记录

2026-12-22 对已归档 2A–2E 完成补充核验与回归修复，修复保存视图多选空数组筛选校验返回 500 的缺陷，见 [补充核验记录](p2a-p2e-verification.md)。现行 2D 已按 `remove-board-drag` 移除卡片拖动与同列手动排序入口，服务端 `/move` 原子契约保留；以下原记录与归档历史保留不改写。

记录日期：2026-12-19。范围：路线图 P2 阶段 2A–2E，对应需求 R01–R07 的可用版本（个人/小团队本机与后续授权前的功能边界）。

## 需求覆盖

| 需求 | 工作包 | P2 已覆盖 | 边界 | 验证入口 |
| --- | --- | --- | --- | --- |
| R01 | 2A 视图与导航、2B 项目设置、2E 体验回归 | 默认表格/状态看板、项目改名与描述、项目设置、双项目隔离、归档查询与恢复 | 成员权限与登录由 3A 交付 | `tests/P2` 2A、`tests/e2e` 2A/2E |
| R02 | 2B 表格与详情、2E 体验回归 | 快速添加单次创建、行内标题/字段编辑、Enter 提交、Esc 无请求取消、详情抽屉编辑正文、归档/恢复保留编号 | 评论、活动记录由 3B 交付 | `tests/e2e` 2B/2E |
| R03 | 2B 表格与详情、2E 体验回归 | 字段新增/重命名/停用、选项维护、数字/文本/日期/布尔/单选/多选行内编辑、字段错误保留草稿、列显隐/顺序/宽度 | `User` 成员字段校验由 3A 交付 | `tests/e2e` 2B/2D/2E、`tests/P1` 1C/1D |
| R04 | 2C 查询工具栏、2E 体验回归 | 表格/看板统一搜索、归档、AND/OR 条件组、排序、分组、游标加载更多、过期响应丢弃、与 API/MCP 同一查询结果集 | 更复杂查询表达式与索引优化持续演进 | `tests/P2` 2D、`tests/e2e` 2C/2D/2E |
| R05 | 1E、2A 视图与导航、2C 查询工具栏、2E 体验回归 | 视图配置 schemaVersion、默认视图、命名另存为、复制、重命名、删除保护、列/卡片配置、保存/重置/分享链接、项目/视图/工作项深链、停用字段修复 | 私有视图与跨项目复制不在本阶段 | `tests/P2` 2A、`tests/e2e` 2A/2B/2C/2D |
| R06 | 2B 表格与详情、2E 体验回归 | 表格默认入口、键盘行内提交/取消、右侧详情抽屉（窄屏全屏）、安全 Markdown 转义与链接过滤、筛选/滚动/焦点保持 | 批量导入与富文本协同不在本阶段 | `tests/e2e` 2B/2E |
| R07 | 2D 看板移动、2E 体验回归 | 任意单选字段分列、空列与未设置列、跨列原子移动（服务端 Rank 更新保留）、相邻校验、Rank 重排与持久化、版本冲突回滚、键盘菜单、显式排序锁定 | 多选字段分列与跨项目拖动不在本阶段；现行界面已移除同列排序入口 | `tests/P2` 2D、`tests/e2e` 2D/2E |

## 自动化验证结果

在仓库根目录执行（最终核对命令与退出码均为 0）：

```powershell
dotnet run --project tests/P2
```

```text
PASS 2A migration defaults, idempotent startup, copy, repair, isolation
PASS 2D optional columns, atomic moves, rank persistence, conflicts
```

```powershell
node tests/e2e/run.mjs
```

```text
PASS 2A view repair, query pause, cross-project isolation
PASS 2B quick add, Escape cancel, number validation, columns, safe Markdown, focus/scroll
PASS 2C unified query, save/reset/share, view copy, stale response isolation
PASS 2D optional/unset columns, atomic conflict rollback, keyboard moves, explicit sort lock
PASS 2E dual-project fixture, table/board parity, narrow reset and keyboard focus
PASS 3A-3C login UI, comments/activity, conflict panel, SSE live sync, offline draft, member removal
```

（最后一行是 P3 阶段追加到同一浏览器脚本的回归场景，见 [P3 验证记录](p3-verification.md)。）

回归同时执行 P1 数据核心测试、冒烟脚本、前端生产构建与 OpenSpec 校验：

```text
dotnet run --project tests/P1            -> PASS 1A–1F
./tests/smoke.ps1                        -> PASS
pnpm --dir web build                     -> tsc --noEmit && vite build 成功
openspec validate --changes --strict     -> 19 passed, 0 failed
```

## 测试证据要点

- **2A 视图与迁移**：`DataCore` 升级到 `P2Views` 后为存量项目生成表格与状态看板，恢复备份后重新启动只生成一份默认视图集合；重复启动不重复创建；复制后修改布局、列宽/顺序与卡片字段并删除原视图，副本配置独立且任务数不变；最后一个视图删除返回 409；停用筛选字段后视图返回 `filter.fieldId` 问题并暂停查询，替换为同类型有效字段后恢复；跨项目视图与字段引用被拒绝。
- **2B 表格体验**：快速添加按一次 Enter 只产生一条记录；编辑状态后按 Esc 服务器值不变且没有写请求；通过项目设置新增数字字段，输入非法值显示“请输入有效数字”并保留草稿，改为 42 后回读为数字并刷新保留；列设置修改宽度、顺序与显隐保存后持久化；含 `<script>` 与 `javascript:` 链接的正文在详情中不执行脚本、不渲染危险链接，关闭详情后搜索条件、滚动位置与触发按钮焦点保持不变；工作项深链可重新打开详情。
- **2C 查询工具栏**：表格与看板在相同搜索和组合 AND 条件下返回相同工作项 ID，并与直接查询接口结果一致；工具栏请求携带相同筛选范围；保存组合条件、临时改动后重置恢复最后保存条件；分享链接只含项目/视图 ID 且新页面恢复已保存搜索与两层筛选；旧项目延迟查询响应在切换新项目后不覆盖新项目结果，新项目从第一页与空查询开始；表格 55 条记录通过游标“加载更多”读取全部。
- **2D 看板移动**：按可选优先级分组时渲染全部选项及“未设置”列，工作项只出现一次；键盘同列移动后刷新顺序保留；显式日期排序时上移/下移与移动菜单禁用并显示提示；后台修改版本后移动目标列返回冲突，界面回滚到旧列并提示，分组值与 Rank 均未提交；成功跨列移动刷新后仍在新列；后端额外验证相邻 Rank 间距耗尽重排、非法邻居原子失败、可选字段清空入未设置列与状态必填保护。
- **2E 体验回归**：研发与内容项目使用不同状态集合和同名工作项，列表/归档/恢复保持项目隔离与编号不变；先改优先级再改状态并刷新互不影响，移出开发后“开发中”保存视图隐藏该项；表格、状态看板、优先级看板与等价 API 查询 ID 集合一致；390px 窄屏侧栏收起、无页面级横向溢出、无结果提示重置恢复列表、键盘打开/关闭详情后焦点回到触发控件。

## 已知边界

- 浏览器回归依赖本机 Playwright/Chromium；失败产物位于 `tests/e2e/artifacts/`。
- 3A 权限、3B 评论/活动、3C SSE 实时更新、3D 自托管发布不在 P2 范围。
