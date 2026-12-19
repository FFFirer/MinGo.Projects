## Why

团队需要在空机安装、升级失败和备份恢复时保留工作数据和访问权限。

**3D 自托管发布** · [实施路线图](../../../../docs/plan/roadmap.md) · [需求 R11](../../../../docs/design/product.md)

前置工作包括[2E](../2026-12-19-p2e-experience-regression/proposal.md)、[3B](../2026-12-19-p3b-collaboration-history/proposal.md)、[3C](../2026-12-19-p3c-live-updates/proposal.md)。

## What Changes

- 建立前后端构建、测试及单镜像流水线。
- 配置迁移门禁、健康检查和持久化卷。
- 编写并演练备份恢复和版本回退。

## Capabilities

### New Capabilities

- `self-hosting` — 自托管发布，覆盖R11。

### Modified Capabilities

无。

## Impact

涉及CI、容器构建、Compose、迁移入口、健康检查和运维手册。本次范围不含多实例集群和托管云服务。
