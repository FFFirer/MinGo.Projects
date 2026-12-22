# external-events Specification

## Purpose
TBD - created by archiving change p4b-external-events. Update Purpose after archive.
## Requirements
### Requirement: 实现签名验证、投递重试和失败记录

系统 SHALL 实现签名验证、投递重试和失败记录。

#### Scenario: 收到错误签名或向暂时不可用的目标投递

- **WHEN** 收到错误签名或向暂时不可用的目标投递
- **THEN** 错误签名无业务副作用，瞬时失败按退避策略重试并记录最终结果。

### Requirement: 建立 GitHub Issues 显式映射与幂等写入

系统 SHALL 建立 GitHub Issues 显式映射与幂等写入。

#### Scenario: 同一创建事件到达两次，随后收到对应 Issue 的更新

- **WHEN** 同一创建事件到达两次，随后收到对应 Issue 的更新
- **THEN** 仅关联一条工作项，仅更新已映射字段。

### Requirement: 关联多次外部运行

系统 SHALL 关联多次外部运行。

#### Scenario: 同一工作项收到一次失败和一次成功的外部执行通知

- **WHEN** 同一工作项收到一次失败和一次成功的外部执行通知
- **THEN** 可查看两次运行引用和结果，项目状态保持原值。
