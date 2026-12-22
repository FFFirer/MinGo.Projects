## ADDED Requirements

### Requirement: 视图独立排序的基本约定

系统 SHALL 为保存视图独立保存顺序，表格、看板和工具按同一视图上下文查询和移动。

#### Scenario: 首次在保存视图中移动工作项

- **WHEN** 首次在保存视图中移动工作项
- **THEN** 仅修改目标视图位置，无视图查询按创建时间和 ID 排序。

### Requirement: 视图独立排序的切换约束

系统 SHALL 删除 WorkItem.Rank，手动移动必须指定 viewId。

#### Scenario: 移动请求缺少 viewId

- **WHEN** 移动请求缺少 viewId
- **THEN** 拒绝移动且不修改分组或任何视图的顺序。

### Requirement: 隔离手动顺序

系统 SHALL 只有 A 的手动顺序改变，显式字段排序下拒绝同组重排。

#### Scenario: 在 A 调整顺序并刷新 A、B 和未指定视图的查询

- **WHEN** 在 A 调整顺序并刷新 A、B 和未指定视图的查询
- **THEN** 只有 A 的手动顺序改变，显式字段排序下拒绝同组重排。

### Requirement: 原子移动

系统 SHALL 返回冲突，字段与位置均不变，刷新重试成功后仅字段跨视图共享。

#### Scenario: 跨列移动遇到过期顺序版本

- **WHEN** 跨列移动遇到过期顺序版本
- **THEN** 返回冲突，字段与位置均不变，刷新重试成功后仅字段跨视图共享。

### Requirement: 隔离查询上下文

系统 SHALL 拒绝请求，不返回其他上下文的数据。

#### Scenario: 使用其他项目的视图或将 A 的游标用于 B

- **WHEN** 使用其他项目的视图或将 A 的游标用于 B
- **THEN** 拒绝请求，不返回其他上下文的数据。
