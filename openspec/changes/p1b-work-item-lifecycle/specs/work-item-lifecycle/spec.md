## ADDED Requirements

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
