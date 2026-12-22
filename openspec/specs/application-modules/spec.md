# application-modules Specification

## Purpose
TBD - created by archiving change modularize-application. Update Purpose after archive.
## Requirements
### Requirement: 应用服务模块化的基本约定

系统 SHALL 按项目与成员、字段、工作项与协作、查询与视图、身份与令牌拆分用例服务，保持单体部署。

#### Scenario: 注册项目成员、字段、工作项协作、查询视图及身份令牌服务

- **WHEN** 注册项目成员、字段、工作项协作、查询视图及身份令牌服务
- **THEN** 按请求共享身份和数据库上下文，只有顶层写用例提交事务。

### Requirement: 应用服务模块化的切换约束

系统 SHALL 移除 Workspace 应用服务及其注册，调用方直接注入用例服务。

#### Scenario: 检查应用服务注册和入口构造参数

- **WHEN** 检查应用服务注册和入口构造参数
- **THEN** 不存在 Workspace 转发层或双实现切换开关。

### Requirement: 共享业务规则

系统 SHALL 调用同一用例，授权、版本冲突及副作用一致，分别按目标 REST 与 MCP 契约返回结果。

#### Scenario: REST 与 MCP 对同一账户执行等价移动或无权操作

- **WHEN** REST 与 MCP 对同一账户执行等价移动或无权操作
- **THEN** 调用同一用例，授权、版本冲突及副作用一致，分别按目标 REST 与 MCP 契约返回结果。

### Requirement: 保持事务边界

系统 SHALL 字段、排序和活动全部回滚，不发送成功事件。

#### Scenario: 在移动写入字段后模拟活动保存失败

- **WHEN** 在移动写入字段后模拟活动保存失败
- **THEN** 字段、排序和活动全部回滚，不发送成功事件。

### Requirement: 验证模块边界

系统 SHALL 服务可解析且无循环依赖，应用层不依赖 HTTP 或 MCP 类型，入口不再依赖旧 Workspace 门面。

#### Scenario: 迁移完成后运行依赖检查并启动应用

- **WHEN** 迁移完成后运行依赖检查并启动应用
- **THEN** 服务可解析且无循环依赖，应用层不依赖 HTTP 或 MCP 类型，入口不再依赖旧 Workspace 门面。
