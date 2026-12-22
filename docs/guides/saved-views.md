# 视图与导航使用说明

对应变更 [2A 视图与导航](../../openspec/changes/archive/2026-12-19-p2a-saved-views/proposal.md)、需求 R05。视图保存带 `schemaVersion: 1` 的配置 JSON，路由与配置只引用稳定的项目、视图、字段与工作项 ID。

## 接口

路径位于 `/api/v1/projects/{projectId}/views`：

| 方法与路径 | 说明 |
| --- | --- |
| `GET /views` | 列出项目视图，按 `position` 排序；每项包含 `config` 与 `issues`。 |
| `GET /views/{viewId}` | 读取单个视图；视图不属于当前项目返回 404 `view_not_found`。 |
| `POST /views` | 新建视图：`{ "name": "本周待验收", "config": { ... } }`，省略配置时使用默认表格配置。 |
| `PATCH /views/{viewId}` | 局部更新 `name` / `config`；名称在同一项目内唯一。 |
| `POST /views/{viewId}/copy` | 复制配置：`{ "name": "可选名称" }`，省略名称时自动生成“副本”名称。 |
| `DELETE /views/{viewId}` | 删除视图；项目只剩一个视图时返回 409 `last_view`。 |

## 配置结构

```json
{
  "schemaVersion": 1,
  "layout": "table",
  "search": "",
  "archived": false,
  "filter": { "op": "eq", "fieldId": "字段 ID", "value": "值" },
  "sortBy": null,
  "descending": false,
  "groupBy": null,
  "columns": [{ "fieldId": "字段 ID", "width": 180, "visible": true }],
  "cardFields": ["字段 ID"]
}
```

- 新项目创建时在同一事务内生成“表格”和“看板”两份默认视图；看板默认按 `status` 字段分组。
- 从 1E 升级时，`P2Views` 迁移为已有项目生成两份默认视图；开发环境启动时 `EnsureDefaultViews` 兜底，重复启动不会重复生成。
- 所有字段引用必须属于当前项目，否则返回 400 `invalid_field`。
- 复制视图只复制配置，不复制工作项；修改副本不影响原视图。
- 删除视图不删除工作项。

## 配置修复与深链

- `GET` 视图时检查 `filter`、`sortBy`、`groupBy` 引用。若字段被停用，保留原配置并返回 `issues`（`code: field_disabled`，`path` 指出具体位置）。
- 前端加载到问题时暂停查询，显示“视图配置待修复”，选择同项目有效字段执行 `PATCH` 替换后清除问题并恢复查询。
- 深链格式：`/projects/{projectId}` 自动进入首个视图；`/projects/{projectId}/views/{viewId}` 定位视图；附加 `/{itemId}` 打开工作项详情。视图 ID 必须属于 URL 中的项目，跨项目链接返回 404 且不显示工作项。
- 分享链接只含项目与视图 ID，不携带未保存的草稿条件；分享页加载服务端保存的配置。

## 界面操作

视图标签位于工作区上层导航，当前标签有 2px 前景色下划线；视图过多时当前标签保持可见，其余从“更多视图”访问。“视图菜单”支持表格/看板布局切换与按名称另存为。工具栏“保存视图”（有草稿时显示）持久化草稿，“重置”恢复最后保存配置；“列与卡片设置”调整列显隐、顺序、宽度和看板卡片字段。

- 草稿按项目与视图 ID 分离基线和内存草稿；打开/关闭详情保留条件，切换项目/视图、刷新或重新打开会静默丢弃未保存修改，不影响主题偏好。
- 项目 Editor/Owner 可在工具栏显式保存，也可按 Ctrl+S 保存有保存上下文的视图草稿；Viewer 仅能临时筛选，界面显示“临时修改”且无保存按钮，服务端拒绝共享视图写入。
- 视图的创建、重命名、复制与删除集中在项目设置的“视图管理”（`/projects/{projectId}/settings/views`），删除需确认；视图标签仍用于快速切换与“另存为”。
