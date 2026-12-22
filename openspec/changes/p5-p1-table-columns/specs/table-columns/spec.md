## ADDED Requirements

### Requirement: 表格列拖动与调宽

系统 SHALL 拖动表头排序并拖动边缘调整宽度。复用 columns 配置，保留现有键盘可达设置入口，区分拖动和点击排序。

#### Scenario: 调整后显式保存

- **WHEN** 调整后显式保存
- **THEN** 刷新恢复目标顺序与宽度，其他视图不变。

#### Scenario: 未保存即离开

- **WHEN** 未保存即离开
- **THEN** 恢复基线，不改字段定义和工作项顺序。
