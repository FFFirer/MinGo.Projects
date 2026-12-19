# collaboration-history Specification

## Purpose

记录工作项评论、层级关系和事务内的变更历史。成员可以追踪变更来源与时间，父子关系不能形成循环，写入失败时不应产生虚假的活动记录。

## Requirements

### Requirement: 实现评论发表、只读展示和作者标识

系统 SHALL 实现评论发表、只读展示和作者标识。

#### Scenario: Editor 发表评论后 Viewer 阅读并尝试回复

- **WHEN** Editor 发表评论后 Viewer 阅读并尝试回复
- **THEN** 展示作者和时间，Viewer 回复被拒且不新增评论。

### Requirement: 实现同项目父子关联与环检测

系统 SHALL 实现同项目父子关联与环检测。

#### Scenario: 设置自身、后代或其他项目任务为父项

- **WHEN** 设置自身、后代或其他项目任务为父项
- **THEN** 三种操作均被拒绝且原父项不变。

### Requirement: 事务写入活动并展示差异

系统 SHALL 事务写入活动并展示差异。

#### Scenario: 一次成功修改后再发起一次失败的字段更新

- **WHEN** 一次成功修改后再发起一次失败的字段更新
- **THEN** 只新增成功操作的记录，操作者、时间、旧值和新值可查。
