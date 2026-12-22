# 工作项生命周期使用说明

对应变更 [1B 工作项生命周期](../../openspec/changes/archive/2026-12-19-p1b-work-item-lifecycle/proposal.md)、需求 R02 与 R10 的写入冲突部分。路径位于 `/api/v1/projects/{projectId}/items`。

## 接口

| 方法与路径 | 说明 |
| --- | --- |
| `GET /items?archived=false` | 列出项目内活动或归档工作项，按 `rank`、`id` 排序。 |
| `POST /items` | 新建工作项，请求 `{ "title": "标题", "body": "可选 Markdown" }`，返回 201 与 `ETag`。 |
| `GET /items/{id}` | 读取详情，响应头包含 `ETag`。 |
| `PATCH /items/{id}` | 仅更新提供的 `title`、`body`，其他系统属性与字段值保持不变。 |
| `POST /items/{id}/archive` | 归档工作项，保留编号与关联数据。 |
| `POST /items/{id}/restore` | 恢复工作项，重新出现在默认列表。 |
| `PUT /items/{id}/fields/{fieldId}` | 写入或替换单个字段值，见[类型化字段读写](typed-field-values.md)。 |
| `DELETE /items/{id}/fields/{fieldId}` | 清除可选字段值，状态字段不可清除。 |

## 版本与 `If-Match`

PATCH、归档、恢复以及字段 PUT/DELETE 都必须携带当前 `ETag`：

```http
PATCH /api/v1/projects/{projectId}/items/{id}
If-Match: "2"
Content-Type: application/json

{ "title": "新的标题" }
```

- 缺少 `If-Match` 返回 428 `version_required`。
- 版本过期返回 412 `version_conflict`，先提交的数据保持不变；客户端应重新读取后再由用户提交。
- 成功写入使 `version` 加一，响应头 `ETag` 与响应体 `version` 同步更新。
- PATCH 未提供的属性保持原值，不会清空正文、字段值或 `rank`。
- `POST /items` 的创建响应同样带 `ETag`，后续写入使用该版本。

## 编号、排序与归档

- `number` 在项目内从 1 递增，事务串行分配并由 `(ProjectId, Number)` 唯一索引兜底；归档或删除（常规接口不提供硬删除）不会复用编号。
- 新建工作项写入 `rank`，列表默认按 `rank` 后 `id` 排序。
- 新建时应用未停用字段的默认值，状态字段默认取第一个选项。
- 归档工作项仍可直接读取与恢复，但常规编辑返回 409 `item_archived`；归档列表使用 `?archived=true`。
- 不存在的项目或工作项分别返回 404 `project_not_found`、`item_not_found`；项目归档时写入返回 409 `project_archived`。

## 一致性边界

1B 提供乐观并发控制所需的版本号与 412/428 响应。多端实时推送、断线重连后的重新查询与草稿合并属于 3C，不在本工作包内。
