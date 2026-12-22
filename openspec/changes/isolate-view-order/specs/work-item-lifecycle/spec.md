## MODIFIED Requirements

### Requirement: 回填项目内编号和 Rank 并实现并发分配

系统 SHALL 维持项目内编号唯一且不复用。迁移时将存量 Rank 一次性写入各视图位置，移除工作项 Rank，创建工作项时仅在各视图分配位置。

#### Scenario: 同一项目并发创建两条工作项

- **WHEN** 同一项目并发创建两条工作项
- **THEN** 两条记录编号不同，归档后编号也不被复用，各视图都能查到两个独立位置。

### Requirement: 增加正文、详情和局部 PATCH

系统 SHALL 支持正文、详情及带版本校验的局部 PATCH，工作项属性更新不改变视图位置。

#### Scenario: 携带当前 ETag 仅修改标题

- **WHEN** 携带当前 ETag 仅修改标题
- **THEN** 正文、字段及各视图位置不变，返回新版本。
