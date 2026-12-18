## ADDED Requirements

### Requirement: 实现首位 Owner 初始化、登录和注销

系统 SHALL 实现首位 Owner 初始化、登录和注销。

#### Scenario: 初始化含原型项目的库后重复启动并退出登录

- **WHEN** 初始化含原型项目的库后重复启动并退出登录
- **THEN** 原项目只归指定初始账户，重启不重置账户，注销后的请求未认证。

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
