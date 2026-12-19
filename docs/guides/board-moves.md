# 看板移动使用说明

对应变更 [2D 看板移动](../../openspec/changes/archive/2026-12-19-p2d-board-moves/proposal.md)、需求 R07。

## 分列规则

- 看板可按任意启用的 `SingleSelect` 字段分组；所有选项都会生成一列，即使没有工作项。
- 非状态字段额外生成“未设置”列，未设置该字段值的工作项只出现在这一列一次。
- 卡片默认展示“卡片字段”配置的字段值；卡片标题和详情按钮打开同一个工作项详情抽屉。

## 服务端移动命令

```http
POST /api/projects/{projectId}/items/{itemId}/move
If-Match: "3"
Content-Type: application/json

{
  "fieldId": "分组字段 ID",
  "choiceId": "目标选项 ID 或 null",
  "afterId": "前一个工作项 ID 或 null",
  "beforeId": "后一个工作项 ID 或 null"
}
```

- `fieldId` 必须是启用的单选字段，`choiceId` 属于该字段；可选字段可传 `null` 移入未设置列，状态字段传 `null` 返回 400 `status_required`。
- `If-Match` 必填，缺失返回 428、版本过期返回 412；也兼容请求体中的 `version`。
- 在一个 SQLite 事务内校验版本、分组值与相邻工作项，计算新的 `rank` 并写入字段值，同时递增版本。相邻项不在目标列或顺序失效返回 409 `stale_neighbors`，整个操作不提交。
- 相邻 `rank` 间距耗尽时只重排项目内排序值（十六进制以上位数不足会报 `rank_exhausted`），保持既有顺序后插入。
- 响应返回更新后的工作项与新 `ETag`。归档工作项返回 409 `item_archived`，归档项目返回 409 `project_archived`。

## 界面交互

- **同列移动**：卡片上的“上移/下移”按钮与拖动使用同一 `/move` 命令；成功后顺序持久化，刷新后查询按新 `rank` 返回。
- **跨列移动**：拖动卡片到目标列/另一张卡片，或使用“移动到列”下拉菜单；目标为列尾时只传 `afterId` 或都为空。
- **乐观更新与回滚**：界面先移动卡片，失败时恢复原布局并显示错误提示。典型冲突返回 412 且服务器未提交分组值和 `rank`。
- **显式排序限制**：工具栏选中任意排序字段后，界面显示“显式排序下不可手动调整顺序”，禁用上下移动、移动菜单和拖动，避免覆盖服务端显式排序结果。
