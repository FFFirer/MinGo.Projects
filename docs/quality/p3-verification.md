# P3 验证与需求覆盖记录

记录日期：2026-12-19；P5 P0-19 冲突保护迁移复核：2026-12-22（详情/表格冲突时保留本地输入、可复制，确认放弃输入后重新加载最新版本，不再展示旧比较面板或原地重提；服务端 `If-Match`、412 快照与 SSE 授权契约不变）。范围：路线图 P3 阶段 3A–3D，对应需求 R08、R09、R10（多端一致性）、R11（自托管发布）。

## 需求覆盖

| 需求 | 工作包 | P3 已覆盖 | 验证入口 |
| --- | --- | --- | --- |
| R08 | 3A 身份与授权 | 首位 Owner 一次性初始化并绑定存量项目、禁止访客自动认领、登录/注销、Cookie 会话与密钥持久化、项目成员隔离与 Owner/Editor/Viewer 角色矩阵、非成员不可枚举、并发保护最后 Owner、User 字段启用与多人负责人校验、登录/初始化/退出/成员管理界面 | `tests/P3` 3A、`tests/e2e` 3A–3C、`tests/smoke.ps1` |
| R09 | 3B 协作记录 | Editor 发表评论、Viewer 只读展示与拒绝回复、父子同项目关联与自引用/后代环/跨项目校验、事务写入活动与旧值/新值/操作者/时间差异、详情抽屉评论与活动时间线 | `tests/P3` 3B、`tests/e2e` 3A–3C |
| R10 | 3C 多端一致性 | 412 冲突附带当前快照（P0-19 迁移后客户端保留输入并可复制、确认放弃后重新加载，不自动覆盖/重提）、按项目授权的 SSE 订阅、提交后 ID/版本提示刷新、移除成员关闭连接、详情与重连草稿保护 | `tests/P3` 3C、`tests/e2e` 3A–3C、P5 回归 |
| R11 | 3D 自托管发布 | 多阶段单镜像 Dockerfile、Compose 迁移门禁/持久卷/健康检查、CI `verify → image → publish` 依赖门禁、`--migrate` 独立迁移入口、`/health` 待迁移 503、同源 SPA/API 托管、SQLite 一致性备份/恢复 CLI 与脚本、隔离目录恢复后数据/权限/成员登录核对 | `tests/P3` 3D、`scripts/verify.ps1`、`.github/workflows/ci.yml`、`Dockerfile`、`docker-compose.yml` |

## 自动化验证结果

在仓库根目录执行：

```powershell
dotnet run --project tests/P3
```

```text
PASS 3A setup, no auto-claim, logout, restart persistence
PASS 3A role matrix, last owner protection, User field multi-select
PASS 3B comments, hierarchy cycle checks, transactional activity diff
PASS 3C conflict snapshot, authorized SSE, removal closes stream
PASS 3D backup/restore, persisted keys, same-origin hosting, health and migration gate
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

回归同时执行既有 P1/P2 测试、冒烟脚本、生产构建与 OpenSpec 校验：

```text
dotnet run --project tests/P1        -> PASS 1A–1F
dotnet run --project tests/P2        -> PASS 2A/2D
./tests/smoke.ps1                    -> PASS
pnpm --dir web build                 -> tsc --noEmit && vite build 成功
openspec validate --changes --strict -> 19 passed, 0 failed
```

## 测试证据要点

- **3A 初始化与隔离**：从 `P2Views` 旧库迁移后，未登录 `GET /api/projects` 返回 401 且 `/api/auth/status` 显示未初始化；`setup` 创建唯一首位 Owner 并把存量项目归其所有；重复 setup 返回 409；注销后受保护请求 401；重启后账户仍唯一且需密码登录。Editor/Viewer/Outsider 分别验证写作用域：非成员列表为空且项目/视图/写接口 404，Viewer 读取成功但创建/字段管理 403，Editor 可改任务但字段/成员管理 403。Owner 降级/移除最后一位返回 409；两位 Owner 并发降级/移除后至少保留一位；普通成员改角色 403。User 字段可创建并启用，多人值去重，混入非成员整次 400 且版本不变。
- **3B 协作与活动**：Editor 评论返回作者/时间，Viewer 可读；Viewer 回复 403 且评论数量不变。自引用、子女、孙代与跨项目父项均被拒绝且原父项不变。成功字段更新写入带操作者、时间、旧值/新值的 `field.updated` 活动；随后用旧版本的失败更新返回 412 且不新增活动。
- **3C 一致性与实时**：同版本两次正文提交后，后提交者收到 412 且响应 `detail` 为最新版本当前值，服务器未被覆盖；服务端仍保留 `detail.version` 快照契约（P5 P0-19 后浏览器改为保留输入并确认放弃后重新加载，不再比较后原地重提）。Viewer 建立 SSE 后，Editor 提交变更收到含工作项 ID 与新版本的 `item.changed`；Owner 移除 userId 后收到 `access.revoked`、流关闭，重连返回 404。断网期间服务器变更在重连后刷新表格/看板，同时保留本地未提交标题草稿，Esc 放弃不覆盖服务器。
- **3D 自托管**：备份当前含项目/字段/视图/成员/账户的库后修改原库，再恢复备份到隔离目录并启动；持久化 Data Protection 密钥使原 Cookie 仍有效，同时成员可重新登录；项目、字段、视图、成员角色完整恢复；同源 `/` 与深层 SPA 路径返回前端页面；`/health` 健康 200，存在待迁移的旧库在 Production 返回 503 `pending_migrations`；`--migrate` 成功迁移，失败连接返回非零退出码。

## 已知环境边界

- 当前工作环境未安装 Docker CLI，因此 `docker build` / `docker compose up` 未在本机实际执行；镜像构建与 Compose 编排在 `.github/workflows/ci.yml` 的 `image` 作业和发布主机上验证。`tests/P3` 已通过真实进程覆盖镜像内同源托管、健康检查、迁移入口、密钥/数据持久化与备份恢复逻辑。
- 离线写入队列、自动合并正文、组织层级和第三方单点登录仍不在 P3 范围。
