## Context

**3D 自托管发布** · [实施路线图](../../../docs/plan/roadmap.md) · [需求 R11](../../../docs/design/product.md)

前置工作包括[2E](../p2e-experience-regression/proposal.md)、[3B](../p3b-collaboration-history/proposal.md)、[3C](../p3c-live-updates/proposal.md)。

团队需要在空机安装、升级失败和备份恢复时保留工作数据和访问权限。涉及CI、容器构建、Compose、迁移入口、健康检查和运维手册。

## Goals / Non-Goals

- 目标为建立前后端构建、测试及单镜像流水线、配置迁移门禁、健康检查和持久化卷、编写并演练备份恢复和版本回退。
- 范围外包括多实例集群和托管云服务。

## Decisions

用同一版本镜像运行一次性迁移和同源应用，分离数据库卷与密钥持久化。使用 SQLite 一致性备份并在隔离环境恢复。

## Risks / Trade-offs

迁移与旧进程并发访问→升级前停止写入，保留匹配镜像及受保护备份。

## Verification

- 锁文件安装、前端构建或 API 测试任一失败时，验证流水线停止且不发布失败版本。
- 空库首次启动、正常重启，再模拟迁移失败时，验证正常运行时同源页面和 API 可用，重启保留数据与密钥，失败版本不接收流量。
- 在隔离目录还原升级前备份并启动匹配版本时，验证项目、字段、视图、权限和成员登录均通过核对。
