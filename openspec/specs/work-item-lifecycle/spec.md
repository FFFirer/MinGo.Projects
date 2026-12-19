# work-item-lifecycle Specification

## Purpose

规定工作项编号、局部更新、并发控制与归档规则。同一项目内的工作项编号保持唯一，客户端以版本为依据提交修改，避免覆盖其他成员已保存的内容。

## Requirements

### Requirement: 回填项目内编号和 Rank 并实现并发分配

系统 SHALL 回填项目内编号和 Rank 并实现并发分配。

#### Scenario: 同一项目并发创建两条工作项

- **WHEN** 同一项目并发创建两条工作项
- **THEN** 两条记录编号不同，归档后编号也不被复用。

### Requirement: 增加正文、详情和局部 PATCH

系统 SHALL 增加正文、详情和局部 PATCH。

#### Scenario: 携带当前 ETag 仅修改标题

- **WHEN** 携带当前 ETag 仅修改标题
- **THEN** 正文、字段及 Rank 不变，返回新版本。

### Requirement: 为系统属性和字段写入统一校验版本

系统 SHALL 为系统属性和字段写入统一校验版本。

#### Scenario: 另一客户端提交后使用旧版本更新状态

- **WHEN** 另一客户端提交后使用旧版本更新状态
- **THEN** 返回 412，保留先提交的内容。

### Requirement: 实现归档及恢复命令

系统 SHALL 实现归档及恢复命令。

#### Scenario: 归档后恢复工作项

- **WHEN** 归档后恢复工作项
- **THEN** 默认列表先隐藏再显示，编号和关联数据相同。
