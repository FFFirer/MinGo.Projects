# timeline-view Specification

## Purpose
TBD - created by archiving change p4c-timeline-view. Update Purpose after archive.
## Requirements
### Requirement: 保存日期字段映射并投影统一查询

系统 SHALL 保存日期字段映射并投影统一查询。

#### Scenario: 用当前筛选创建日期视图并刷新

- **WHEN** 用当前筛选创建日期视图并刷新
- **THEN** 保留字段映射与条件，同日开始结束的任务显示一天。

### Requirement: 处理缺失日期与反向区间

系统 SHALL 处理缺失日期与反向区间。

#### Scenario: 分别打开缺少结束日期和结束早于开始的记录

- **WHEN** 分别打开缺少结束日期和结束早于开始的记录
- **THEN** 两条记录在对应异常区域可见，不绘制错误时间条。

### Requirement: 复用版本化日期更新

系统 SHALL 复用版本化日期更新。

#### Scenario: 在时间轴修改日期后回到表格

- **WHEN** 在时间轴修改日期后回到表格
- **THEN** 同一工作项显示新日期，无额外任务副本。
