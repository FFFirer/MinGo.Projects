# project-access Specification

## Purpose

规定账户初始化、管理员权限、项目角色和负责人选择规则。区分全局账户管理和项目内授权，确保项目始终有负责人管理成员，避免将任务分配给非成员。

## Requirements

### Requirement: 实现首位 Owner 初始化、登录和注销

系统 SHALL 实现首位 Owner 初始化、登录和注销。

#### Scenario: 初始化含原型项目的库后重复启动并退出登录

- **WHEN** 初始化含原型项目的库后重复启动并退出登录
- **THEN** 原项目只归指定初始账户，重启不重置账户，注销后的请求未认证。

#### Scenario: 全局账户管理

- **WHEN** 已登录用户创建新账户
- **THEN** 仅初始化管理员可以创建，其他用户即使拥有项目也收到 403。

### Requirement: 执行项目成员隔离与角色矩阵

系统 SHALL 执行项目成员隔离与角色矩阵。

#### Scenario: 非成员枚举、Viewer 直接写入、Editor 修改任务再尝试管理字段

- **WHEN** 非成员枚举、Viewer 直接写入、Editor 修改任务再尝试管理字段
- **THEN** 非成员看不到项目，Viewer 写入被拒，Editor 仅任务修改成功。

### Requirement: 保护最后一位 Owner 并支持成员变更

系统 SHALL 保护最后一位 Owner 并支持成员变更。

#### Scenario: 同时尝试移除或降级仅剩的两位 Owner

- **WHEN** 同时尝试移除或降级仅剩的两位 Owner
- **THEN** 最终至少保留一位 Owner，普通成员无权更改角色。

### Requirement: 启用多人负责人校验和 User 编辑器

系统 SHALL 启用多人负责人校验和 User 编辑器。

#### Scenario: 选择多位成员并混入其他项目用户

- **WHEN** 选择多位成员并混入其他项目用户
- **THEN** 整次失败，移除非成员后可保存并回读多人。

#### Scenario: 负责人变更

- **WHEN** 在表格中追加负责人，随后从项目移除一位默认负责人
- **THEN** 追加操作保留已有选择，移除操作仅从默认值中剔除该成员，新建工作项仍可成功。
