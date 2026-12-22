# 类型化字段读写使用说明

对应变更 [1D 类型化字段读写](../../openspec/changes/archive/2026-12-19-p1d-typed-field-values/proposal.md)、需求 R03。路径位于 `/api/v1/projects/{projectId}/items/{itemId}/fields/{fieldId}`。

## 写入与清除

```http
PUT /api/v1/projects/{projectId}/items/{itemId}/fields/{fieldId}
If-Match: "3"
Content-Type: application/json

{ "value": "2026-12-01" }
```

- 单选用 `{ "choiceId": "选项 ID" }`，也兼容 `{ "value": "选项 ID" }`；两者同时提供返回 400 `ambiguous_value`。
- 多选传入选项 ID 数组，例如 `{ "value": ["a", "b"] }`。
- `DELETE` 同一路径清除可选字段值；清除状态字段返回 400 `status_required`，状态保持原值且版本不变。
- 写入与清除都需要当前 `If-Match`，成功时 `version` 加一并在响应头返回新 `ETag`。
- 停用字段拒绝写入（400 `field_disabled`）；项目归档返回 409 `project_archived`；工作项归档返回 409 `item_archived`。

## 类型规则

| 类型 | 请求值 | 规则 |
| --- | --- | --- |
| `Text` | JSON 字符串 | 原样保存；空字符串是有效值。 |
| `Number` | JSON 数字 | 必须有限，接受 `0`。 |
| `Date` | 字符串 `"yyyy-MM-dd"` | 必须是有效日历日期；非法日期如 `2026-02-29` 返回 400 `invalid_value`。 |
| `Boolean` | `true` / `false` | 区分“未设置”和 `false`。 |
| `URL` | 字符串 | 仅接受绝对 `http` / `https` 地址；`javascript:` 等返回 400 `invalid_value`。 |
| `SingleSelect` | 选项 ID | 必须属于当前项目的当前字段。 |
| `MultiSelect` | 选项 ID 数组 | 重复项去重；任一选项跨项目或不存在时整次拒绝，版本不变。 |
| `User` | — | 契约占位，待 3A 成员能力启用。 |

## 读取

`GET /api/v1/projects/{projectId}/items/{itemId}`、工作项列表与查询接口返回 `values` 数组。每项包含 `fieldId`、`choiceId`（单选）与按原类型序列化的 `value`：数字 `0` 仍为数字，布尔 `false` 仍为布尔，日期仍为 `yyyy-MM-dd`，多选为去重后的选项 ID 数组。未设置字段不出现在 `values` 中；清除值为 `false` 的字段会移除该值，使其重新变为未设置。

## 项目隔离

引用外部项目的选项 ID 返回 400 `invalid_option`；字段 ID 不在当前项目中返回 404 `field_not_found`；项目不匹配的选项不会写入且不递增版本。
