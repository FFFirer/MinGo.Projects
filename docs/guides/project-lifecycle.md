# 项目生命周期使用说明

对应变更 [1A 项目生命周期](../../openspec/changes/archive/2026-12-19-p1a-project-lifecycle/proposal.md)、需求 R01。接口根路径为 `/api/v1/projects`，错误统一返回 RFC 9457 `application/problem+json`，包含 `type`、`title`、`status`、`instance`、`code`、`traceId`，可选 `path`；详见 [API v1 契约](api-v1.md)。

## 接口

| 方法与路径 | 说明 |
| --- | --- |
| `GET /api/v1/projects?archived=false` | 默认只列出活动项目；`archived=true` 只列出归档项目。按名称排序。 |
| `POST /api/v1/projects` | 新建项目。`name` 必填；可选 `description` 与 `statuses`（字符串数组）。 |
| `GET /api/v1/projects/{projectId}` | 读取项目详情，含 `archivedAt` 与按位置排序的 `fields`。 |
| `PATCH /api/v1/projects/{projectId}` | 局部更新 `name`、`description`；未提供字段保持原值，`description: ""` 清空描述。 |
| `POST /api/v1/projects/{projectId}/archive` | 归档项目，重复调用保持同一 `archivedAt`。 |
| `POST /api/v1/projects/{projectId}/restore` | 恢复项目，重复调用结果相同。 |

新建项目示例：

```json
POST /api/v1/projects
{
  "name": "研发",
  "description": "**本周目标**",
  "statuses": ["待处理", "开发", "评审", "发布"]
}
```

省略 `statuses` 时生成“待处理、进行中、已完成”三个状态选项。状态字段使用稳定键 `status`，第一个选项作为默认值。响应保留原型的 `id`、`name`、`fields[].id`、`choices[].id` 结构，并增加 `description`、`archivedAt` 与字段类型信息。

## 界面操作

- 项目列表首页展示当前账户可访问的项目，默认隐藏归档，可按名称/描述搜索、按名称升降序并勾选“显示归档”；全部为空或搜索无匹配分别提供新建引导与清空搜索。归档项目带“已归档”标记。
- 项目设置 `/projects/{projectId}/settings/danger` 仅 Owner 可执行归档/恢复；归档需在确认框输入与项目名称完全一致的文本后才允许提交，恢复后保留原配置与编号。不提供永久删除项目入口。

- 项目名与状态名去除首尾空格后长度必须为 1–200；空名称返回 400 `invalid_name`。
- 归档项目仍可读取和恢复，但创建工作项、修改字段定义、变更工作项等写入返回 409 `project_archived`，数据保持不变。
- 不存在的项目返回 404 `project_not_found`。
- 所有写入在 SQLite 事务内重新检查归档状态，不能通过直接调用子资源绕过。
- OpenAPI 文档在开发环境由 `GET /openapi/v1.json` 提供。

## 数据迁移

初始迁移 `20261218160137_Initial` 保持不动，增量迁移 `20261218163416_DataCore` 为已有项目补充空描述与空归档时间，并按创建时间和 ID 回填项目内编号、排序值、字段类型和默认值。升级前备份 SQLite 文件；在上一版本副本上验证迁移成功且原项目、工作项、字段和选项 ID 不变后再部署。
