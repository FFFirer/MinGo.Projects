# 协作记录使用说明

对应变更 [3B 协作记录](../../openspec/changes/archive/2026-12-19-p3b-collaboration-history/proposal.md)、需求 R09。评论与活动都按项目、工作项授权，读取需要 Viewer+，发表评论需要 Editor+。

## 评论

| 方法与路径 | 所需角色 | 说明 |
| --- | --- | --- |
| `GET /api/v1/projects/{projectId}/items/{itemId}/comments` | Viewer+ | 按创建时间升序返回评论；包含 `authorId`、`authorUsername`、`authorDisplayName`、`body`、`createdAt`。 |
| `POST /api/v1/projects/{projectId}/items/{itemId}/comments` | Editor+ | `{ "body": "评论内容" }`；去除首尾空白后长度 1–10000，归档工作项拒绝（409 `item_archived`）。 |

- 评论写入不递增工作项版本，只新增一条 `comment.added` 活动；Viewer 直接调用 POST 返回 403，不产生评论或活动。
- 详情抽屉展示评论作者、时间和内容；只读角色看到只读提示，不显示发表评论表单。

## 父子关系

`PATCH /api/v1/projects/{projectId}/items/{itemId}` 接受 `parentId` 字段（放在工作项 PATCH 的请求体中，仍需 `If-Match`）：

```json
{ "parentId": "父工作项 ID" }
```

- `parentId: null` 清除父项；省略该字段保持原父项不变。
- 父项必须是同一项目中的其他工作项：自引用、父项为后代（成环）或跨项目/不存在均返回 400 `invalid_parent` / `parent_cycle`，原父项保持不变。
- 环检测在同一写事务内沿父链查询祖先并在写入前拒绝冲突。
- 工作项响应新增 `parentId`；详情抽屉在有父项时显示父工作项编号与标题。

## 活动时间线

| 方法与路径 | 所需角色 | 说明 |
| --- | --- | --- |
| `GET /api/v1/projects/{projectId}/items/{itemId}/activity` | Viewer+ | 按时间倒序返回活动数组，包含操作者、时间、类型、字段及旧值/新值。 |

活动类型包括 `item.created`、`item.updated`（标题、正文、父项等按字段记录）、`item.archived`、`item.restored`、`field.updated`（字段键、字段 ID、旧值、新值）、`item.moved`（选项与 Rank 前后值）和 `comment.added`。

- 活动由应用用例与业务变更在同一事务中写入并一起提交；字段更新失败、版本冲突、父子环、权限拒绝等不会留下活动记录。
- 同一字段更新成功与随后一次失败更新只新增前者一条 `field.updated`，其中 `oldValue`/`newValue` 为可解析的 JSON 值，`actorDisplayName` 与 `createdAt` 可查。
- 详情抽屉展示“活动”时间线和旧值→新值差异；字段选项值在界面中尽量显示选项名。
