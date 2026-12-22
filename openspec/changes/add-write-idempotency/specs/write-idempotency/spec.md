## ADDED Requirements

### Requirement: 写入幂等的基本约定

系统 SHALL 首批覆盖工作项创建和评论新增。REST 接受 Idempotency-Key，MCP 接受 idempotencyKey，CLI 支持传入并在重试时复用。

#### Scenario: 通过 REST 的 Idempotency-Key 或 MCP 的 idempotencyKey 发起写入

- **WHEN** 通过 REST 的 Idempotency-Key 或 MCP 的 idempotencyKey 发起写入
- **THEN** 按账户、项目、操作和键保留成功结果 24 小时，CLI 重试复用原键，缺键拒绝写入。

### Requirement: 写入幂等的切换约束

系统 SHALL 创建工作项和评论必须携带幂等键，Web 与 CLI 按逻辑操作生成并复用。

#### Scenario: REST 或 MCP 创建请求缺少有效幂等键

- **WHEN** REST 或 MCP 创建请求缺少有效幂等键
- **THEN** 返回 invalid_idempotency_key，REST 状态为 400，不产生业务写入。

### Requirement: 去重并发请求

系统 SHALL 只提交一份业务数据和活动，返回同一资源 ID，重启后保留期内仍可重放。

#### Scenario: 两个入口同账户同键同载荷并发创建同一工作项或评论

- **WHEN** 两个入口同账户同键同载荷并发创建同一工作项或评论
- **THEN** 只提交一份业务数据和活动，返回同一资源 ID，重启后保留期内仍可重放。

### Requirement: 拒绝键冲突

系统 SHALL 拒绝写入并返回 idempotency_conflict，HTTP 状态为 409。

#### Scenario: 保留期内同键改变正文或评论目标

- **WHEN** 保留期内同键改变正文或评论目标
- **THEN** 拒绝写入并返回 idempotency_conflict，HTTP 状态为 409。

### Requirement: 重放前重新授权

系统 SHALL 遵循当前拒绝访问契约，不泄露缓存内容。

#### Scenario: 原调用者失去项目权限后重试

- **WHEN** 原调用者失去项目权限后重试
- **THEN** 遵循当前拒绝访问契约，不泄露缓存内容。

### Requirement: 允许失败重试

系统 SHALL 重试可成功且仅产生一条已提交记录。

#### Scenario: 首笔事务回滚后用相同键重试

- **WHEN** 首笔事务回滚后用相同键重试
- **THEN** 重试可成功且仅产生一条已提交记录。
