# 字段定义使用说明

对应变更 [1C 字段定义](../../openspec/changes/archive/2026-12-19-p1c-field-definitions/proposal.md)、需求 R03。路径位于 `/api/v1/projects/{projectId}/fields`。

## 接口

| 方法与路径 | 说明 |
| --- | --- |
| `GET /fields` | 返回项目字段，按 `position`、`id` 排序。 |
| `POST /fields` | 新建字段：`{ "key": "priority", "name": "优先级", "type": "SingleSelect", "choices": ["低", "高"], "defaultValue": null }`。 |
| `PATCH /fields/{id}` | 局部更新 `name`、`position`、`disabled`、`defaultValue`。 |
| `POST /fields/{id}/choices` | 为单选/多选字段追加选项：`{ "name": "紧急", "color": "#dc2626" }`。 |
| `PATCH /fields/{id}/choices/{choiceId}` | 修改选项 `name`、`position`、`color`。 |
| `GET /fields/{id}/choices/{choiceId}/impact` | 预览移除影响：`{ "count": 3, "isDefault": true }`。 |
| `DELETE /fields/{id}/choices/{choiceId}?replacement={choiceId}` | 移除选项，可指定同字段替代选项。 |

## 类型与默认值

- 支持类型：`SingleSelect`、`MultiSelect`、`Text`、`Number`、`Boolean`、`Date`、`URL`、`User`。
- 只有 `SingleSelect` 与 `MultiSelect` 接受 `choices`；其他类型传入选项返回 400 `unexpected_choices`。
- 默认值按字段类型校验，必须引用同一项目同一字段的有效选项；跨项目或外部选项返回 400 `invalid_option`，原配置保持不变。
- `status` 是稳定键，显示名和选项名可以修改。状态字段唯一且必需，不能停用，也不能把默认值设为 `null`（400 `status_required`）。
- `User` 类型在 P1 仅保留契约并默认停用；启用返回 400 `members_pending`，成员校验由 3A 交付。
- 普通字段可以停用；停用字段的值保留，但写入返回 400 `field_disabled`。

## 移除选项

1. 先调用 `GET .../impact` 查看受影响工作项数量及是否被默认值引用。
2. 若选项在使用中或被默认值引用，必须提供 `replacement`；否则返回 409 `replacement_required`。
3. 替换在同一事务内更新引用、默认值并移除选项；单选直接改引用，多选替换并去重，同时递增受影响工作项的 `version`。中途失败时全部回滚。
4. 最后一个选项、替代项等于被移除项或替代项属于其他字段时返回 400 `invalid_replacement` / `invalid_option`。

其他错误：重复字段键 `duplicate_key`、重复选项名 `duplicate_choice`、选项数量越界 `invalid_choices`、字段不存在 `field_not_found`（404）。

## 界面管理

字段与选项集中在项目设置 `/projects/{projectId}/settings/fields`，由项目 Owner 维护；字段定义由项目内各视图共享。删除选项前界面会读取 `impact` 显示受影响工作项数量，在用或默认选项必须选择替代项后才执行“删除并迁移”。普通成员界面只读且服务端拒绝非法修改。字段不提供永久删除，只提供停用/启用以保留历史值；停用字段被视图引用时会在视图中显示修复入口。
