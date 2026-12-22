# extension-evaluation Specification

## Purpose
TBD - created by archiving change p4d-extension-evaluation. Update Purpose after archive.
## Requirements
### Requirement: 评估仅复制配置的项目模板

评估交付物 SHALL 评估仅复制配置的项目模板。

#### Scenario: 以含成员和历史记录的项目试做模板

- **WHEN** 以含成员和历史记录的项目试做模板
- **THEN** 样例仅复制字段、选项与视图并重映射 ID，不带任务、成员和令牌。

### Requirement: 评估迭代字段的周期边界

评估交付物 SHALL 评估迭代字段的周期边界。

#### Scenario: 样例包含相邻周期交界日、未分配项和跨周期任务

- **WHEN** 样例包含相邻周期交界日、未分配项和跨周期任务
- **THEN** 报告说明归属与结转规则及现有日期字段的适用范围。

### Requirement: 核对统计与统一查询的一致性

评估交付物 SHALL 核对统计与统一查询的一致性。

#### Scenario: 按相同权限和筛选比较分组统计与工作项清单

- **WHEN** 按相同权限和筛选比较分组统计与工作项清单
- **THEN** 报告记录分组计数差异及原因，未授权数据不计入。

### Requirement: 评估轻量自动化的循环保护

评估交付物 SHALL 评估轻量自动化的循环保护。

#### Scenario: 样例中两条规则互相触发并重复投递同一事件

- **WHEN** 样例中两条规则互相触发并重复投递同一事件
- **THEN** 演示可终止且无重复副作用，报告说明幂等键、终止条件和审计方案。
