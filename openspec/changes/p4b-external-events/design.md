## Context

**4B 外部事件** · [实施路线图](../../../docs/plan/roadmap.md) · [需求 R12 扩展](../../../docs/design/product.md)

前置工作包括[3B](../p3b-collaboration-history/proposal.md)、[3D](../p3d-self-hosting/proposal.md)。本项按需启动。

外部 Issue 和执行结果需要可重复投递的关联方式，同时保持项目业务状态独立。涉及事件收发、SQLite 事件表、GitHub Issues 和 AIWorkbench 适配器。

## Goals / Non-Goals

- 目标为实现签名验证、投递重试和失败记录、建立 GitHub Issues 显式映射与幂等写入、关联多次 AIWorkbench 运行。
- 范围外包括内置任务执行器与自动关闭工作项。

## Decisions

事务内保存待投递事件，后台限次重试。按项目、来源和事件 ID 去重，以外部对象 ID 维护映射，区分对象更新与投递重放。

## Risks / Trade-offs

Webhook 回环或重放→校验签名与时间窗并保留来源链，拒绝自身回送事件。

## Verification

- 收到错误签名或向暂时不可用的目标投递时，验证错误签名无业务副作用，瞬时失败按退避策略重试并记录最终结果。
- 同一创建事件到达两次，随后收到对应 Issue 的更新时，验证仅关联一条工作项，仅更新已映射字段。
- 同一工作项收到一次失败和一次成功的外部执行通知时，验证可查看两次运行引用和结果，项目状态保持原值。

## Migration Plan

先备份 SQLite 并记录迁移版本。在空库和上一版本的副本应用增量迁移，核对原有项目、工作项与选项引用，再部署应用。升级失败时停止写入，恢复备份和匹配的应用版本。
