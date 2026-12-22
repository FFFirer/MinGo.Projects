# 身份与授权使用说明

对应变更 [3A 身份与授权](../../openspec/changes/archive/2026-12-19-p3a-project-access/proposal.md)、需求 R08。除公开认证接口与健康检查外，所有 `/api/v1/**` 请求都需要登录并具备对应项目的成员角色。

## 初始化、登录与注销

| 方法与路径 | 权限 | 说明 |
| --- | --- | --- |
| `GET /api/v1/auth/status` | 公开 | 返回 `{ initialized, user, isAdmin }`；用于前端判断显示初始化页、登录页以及服务端计算的管理能力。 |
| `POST /api/v1/auth/setup` | 仅未初始化 | `{ username, displayName, password }` 创建首位 Owner，并把当前所有未归属项目绑定为 Owner。只能成功一次，重复调用返回 409 `already_initialized`。 |
| `POST /api/v1/auth/login` | 公开 | `{ username, password }` 校验 PBKDF2-SHA256 密码并写入 HttpOnly、SameSite=Lax 的 `mingo_session` Cookie。 |
| `POST /api/v1/auth/logout` | 公开 | 清除会话 Cookie；注销后的受保护请求返回 401 `unauthorized`。 |
| `GET /api/v1/auth/me` | 已登录 | 返回当前用户 `{ id, username, displayName }`。 |
| `POST /api/v1/users` | 初始化管理员 | 创建供其他成员登录的账户；用户名大小写不敏感唯一。不会自动授予项目访问权。 |
| `GET /api/v1/admin/capabilities` | 初始化管理员（IsAdmin） | 返回 `{ isAdmin, groups, account }`；非管理员返回 403 `forbidden` 且不含账户或分组数据。 |

升级时，AccountAdministration 迁移将 Users 表中 rowid 最小的账户设为初始化管理员。项目 Owner 权限仅适用于本项目。注销失败时请重试，浏览器会话可能仍然有效。

升级时也会清理已离开项目的默认负责人。移除成员会同步清理 User 字段默认值，保留已有工作项的历史分配。再次编辑该字段时只能提交现有成员。

- 首位访客不会被自动认领或自动成为 Owner；没有调用初始化接口时项目 API 一律 401。
- 初始化不会在重启时重置账户或项目归属；数据保护密钥可通过 `Auth:KeysPath` 持久化，使已登录 Cookie 在重启后仍有效。
- 非 `GET`/`HEAD` 请求若携带 `Origin` 头，必须与当前请求的 `Host` 同源，否则返回 403 `invalid_origin`。

## 项目成员与角色

| 方法与路径 | 所需角色 | 说明 |
| --- | --- | --- |
| `GET /api/v1/projects` | 已登录 | 只返回当前用户为成员的项目；归档参数 `archived` 与原有行为一致。 |
| `GET /api/v1/projects/{id}/members` | Viewer+ | 列出成员与角色。 |
| `POST /api/v1/projects/{id}/members` | Owner | `{ username, role }` 添加已有账户；角色为 `Owner` / `Editor` / `Viewer`。 |
| `PATCH /api/v1/projects/{id}/members/{userId}` | Owner | `{ role }` 调整角色；降级最后一位 Owner 返回 409 `last_owner`。 |
| `DELETE /api/v1/projects/{id}/members/{userId}` | Owner | 移除成员；移除最后一位 Owner 返回 409 `last_owner`。 |

角色矩阵（实际检查位于应用层统一写入事务与读取入口，HTTP 与 MCP 工具共用）：

| 操作 | Viewer | Editor | Owner |
| --- | --- | --- | --- |
| 阅读项目、视图、工作项、查询、评论、活动 | ✓ | ✓ | ✓ |
| 创建/修改/移动/归档工作项，维护视图、发表评论 | — | ✓ | ✓ |
| 修改项目名称/描述/归档、字段与选项、成员管理 | — | — | ✓ |

- 非成员访问项目或其任意子资源统一返回 404 `project_not_found`，不暴露项目是否存在，也不出现在项目列表中。
- 角色权限不足返回 403 `forbidden`（不存在的项目/非成员仍返回 404）。
- 新建项目时创建者自动成为该项目的 Owner。
- 两个 Owner 并发降级/移除时通过 SQLite 写事务串行校验，最终至少保留一位 Owner。

## User 字段（多人负责人）

- 字段类型 `User` 已开放创建、启用和编辑（不再要求成员功能占位）。
- `PUT /api/v1/projects/{id}/items/{itemId}/fields/{fieldId}` 接受用户 ID 数组，例如 `{ "value": ["user-1", "user-2"] }`；重复 ID 去重，任一用户不是当前项目成员时整次返回 400 `invalid_member`，版本不变。
- 默认值同样进行项目成员校验；`DELETE` 或 `{ "value": [] }` 清除该字段的负责人值。
- 表格单元格使用项目成员复选框作为 User 编辑器，看板卡片和详情抽屉显示成员名称。
- 前端登录/初始化页采用无边框居中表单（宽 320–360px），登录页和项目列表标题使用 MinGo Projects；工作区使用固定双层顶部导航，账户头像菜单提供“个人设置”和（仅全局管理员可见的）“系统管理”，不再有常驻项目侧栏。
- 项目成员、字段与选项、视图管理、危险操作集中在 `/projects/{projectId}/settings/*`，仅 Owner 可执行字段/成员/归档操作，普通成员界面只读且服务端仍返回 403/409；最后一位 Owner 不能降级或移除。
- 旧 `/admin` 与 `/admin/{projectId}` 链接仍可达：普通账户可进入并跳转个人设置，系统管理独立判断 `IsAdmin` 且不泄露数据。
