# 统一查询使用说明

对应变更 [1E 统一查询](../../openspec/changes/archive/2026-12-19-p1e-project-query/proposal.md)、需求 R04。接口为 `POST /api/v1/projects/{projectId}/items/query`，HTTP 与 MCP 工具 `query_items` 共用同一查询处理器。

## 请求

```json
{
  "search": "spec",
  "archived": false,
  "filter": {
    "op": "and",
    "children": [
      { "fieldId": "日期字段 ID", "op": "gte", "value": "2026-12-01" },
      { "fieldId": "日期字段 ID", "op": "lte", "value": "2026-12-02" },
      { "fieldId": "布尔字段 ID", "op": "eq", "value": false }
    ]
  },
  "sortBy": "排序字段 ID",
  "descending": false,
  "groupBy": "单选字段 ID",
  "limit": 50,
  "cursor": "不透明游标"
}
```

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `search` | 空 | 忽略大小写匹配标题或正文。 |
| `archived` | `false` | `false` 只查活动项；`true` 只查归档项。 |
| `filter` | 无 | AND/OR 条件树或单条条件。 |
| `sortBy` | `rank` | 字段 ID；支持 `Text`、`URL`、`Number`、`Date`、`Boolean`、`SingleSelect`。 |
| `descending` | `false` | 反转排序值顺序，未设置值始终置后。 |
| `groupBy` | 无 | 仅支持单选字段；按选项顺序分组，非 `status` 字段追加未设置分组。 |
| `limit` | `50` | 每组页大小，范围 1–100。 |
| `cursor` | 无 | 服务端签发的不透明游标，绑定项目、查询条件与分组。 |

## 条件树与操作符

- 条件组：`{ "op": "and" | "or", "children": [ ... ] }`，子节点 1–32 个，嵌套深度不超过 6。
- 空值判断：`{ "op": "isEmpty", "fieldId": "字段 ID" }`，对任意字段可用。
- 类型操作符：`Number`、`Date` 支持 `gte`、`lte`、`eq`；`Boolean`、`SingleSelect`、`URL` 支持 `eq`；`Text` 支持 `eq`、`contains`；`MultiSelect` 支持 `any`（包含任一）与 `all`（全部包含），值必须是非空选项 ID 数组。
- 操作符必须与字段类型匹配；错误返回 400 并带 `path`，如 `filter.children[0]`，便于定位具体条件。

## 范围、排序与分页

- 项目范围位于整棵条件树外层，搜索、OR 条件与分组都不能跨项目返回数据。
- 布尔 `eq: false` 只匹配显式设置为 `false` 的记录，未设置值不匹配。
- 排序以“排序字段值 + `id`”组成稳定键，值相同按 `id` 升序打破平局；未设置值始终排在最后，包括降序查询。
- 游标同时编码查询指纹、分组和最后一条记录的键；条件、项目或分组被修改后旧游标失效（400 `invalid_cursor`）。长文本排序时游标保存边界记录 ID 和文本摘要，边界记录被删除或排序值变化后需重新查询。数据稳定时所有页无重复、无遗漏，`total` 为该组总数。
- 响应 `groups` 每组包含 `choiceId`（非分组查询为 `null`）、`total`、`items` 与 `next`。首次不带游标请求会返回各分组首页；对包含后续页的分组逐个携带其 `next` 继续读取。
- SQLite 索引覆盖项目归档与排序 `(ProjectId, IsArchived, Rank, Id)` 以及字段/选项反查，测试通过 `EXPLAIN QUERY PLAN` 核对。

错误码：`invalid_limit`、`invalid_group`、`invalid_filter`、`invalid_children`、`invalid_field`、`invalid_operator`、`empty_selection`、`invalid_sort`、`invalid_cursor`、`project_not_found`。
