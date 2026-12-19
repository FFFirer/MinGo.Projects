## Why

当前所有本机请求均能修改全部项目，团队使用前需要明确项目归属和成员范围。

**3A 身份与授权** · [实施路线图](../../../../docs/plan/roadmap.md) · [需求 R08](../../../../docs/design/product.md)

前置工作包括[1A](../2026-12-19-p1a-project-lifecycle/proposal.md)、[1D](../2026-12-19-p1d-typed-field-values/proposal.md)。

## What Changes

- 实现首位 Owner 初始化、登录和注销。
- 执行项目成员隔离与角色矩阵。
- 保护最后一位 Owner 并支持成员变更。
- 启用多人负责人校验和 User 编辑器。

## Capabilities

### New Capabilities

- `project-access` — 身份与授权，覆盖R08。

### Modified Capabilities

无。

## Impact

涉及账号与成员迁移、ASP.NET Core 授权策略、Cookie、登录页和负责人控件。**BREAKING** 受保护 API 需要认证→同步升级原型客户端和测试夹具，禁止首位访客自动认领。本次范围不含组织层级和第三方单点登录。
