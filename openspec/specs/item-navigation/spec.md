# item-navigation Specification

## Purpose
TBD - created by archiving change p5-p1-item-navigation. Update Purpose after archive.
## Requirements
### Requirement: 相邻工作项导航

系统 SHALL 提供上一条和下一条按钮。沿当前筛选与排序后的展示顺序复用分页游标，切换前保护未提交正文。

#### Scenario: 从当前页最后一条选择下一条

- **WHEN** 从当前页最后一条选择下一条
- **THEN** 取得下一页首项，无重复跳过，保持条件。

#### Scenario: 处于结果首尾或目标失权

- **WHEN** 处于结果首尾或目标失权
- **THEN** 禁用越界方向，失权不显示旧内容。

