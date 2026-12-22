# api-contract-v1 Specification

## Purpose
TBD - created by archiving change version-api-errors. Update Purpose after archive.
## Requirements
### Requirement: API 版本与错误契约的基本约定

系统 SHALL 公开 /api/v1 并统一 RFC 9457 错误，删除未版本化 REST 路由及原错误格式，更新 Web 客户端与 OpenAPI。

#### Scenario: 请求 /api/v1 下的资源发生错误

- **WHEN** 请求 /api/v1 下的资源发生错误
- **THEN** 返回 application/problem+json，包含 type、title、status、instance、code、traceId，HTTP 状态与 status 一致。

### Requirement: API 版本与错误契约的切换约束

系统 SHALL REST 仅提供 /api/v1，删除未版本化路由和原错误格式。

#### Scenario: 请求 /api/projects 或 /api/v2/projects

- **WHEN** 请求 /api/projects 或 /api/v2/projects
- **THEN** 返回 404 问题详情，不重定向，不返回 SPA 页面。

### Requirement: 验证认证边界

系统 SHALL 有效会话按项目权限访问，单独使用工具令牌返回 401。

#### Scenario: 分别使用有效会话和个人工具令牌访问受保护的 v1 项目接口

- **WHEN** 分别使用有效会话和个人工具令牌访问受保护的 v1 项目接口
- **THEN** 有效会话按项目权限访问，单独使用工具令牌返回 401。

### Requirement: 规范错误格式

系统 SHALL 分别返回 400、401、403、404、500 及对应问题详情，响应不含堆栈或密钥。

#### Scenario: v1 发生无效输入、未登录、禁止访问、未知版本或未处理异常

- **WHEN** v1 发生无效输入、未登录、禁止访问、未知版本或未处理异常
- **THEN** 分别返回 400、401、403、404、500 及对应问题详情，响应不含堆栈或密钥。

### Requirement: 保留冲突恢复

系统 SHALL 分别返回 428 或 412，授权后的 412 保留当前快照，OpenAPI 声明两种响应。

#### Scenario: 工作项更新缺少或携带过期 If-Match

- **WHEN** 工作项更新缺少或携带过期 If-Match
- **THEN** 分别返回 428 或 412，授权后的 412 保留当前快照，OpenAPI 声明两种响应。
