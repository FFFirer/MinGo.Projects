## Why

外部 Issue 和执行结果需要可重复投递的关联方式，同时保持项目业务状态独立。

**4B 外部事件** · [实施路线图](../../../docs/plan/roadmap.md) · [需求 R12 扩展](../../../docs/design/product.md)

前置工作包括[3B](../archive/2026-12-19-p3b-collaboration-history/proposal.md)、[3D](../archive/2026-12-19-p3d-self-hosting/proposal.md)。本项按需启动。

## What Changes

- 实现签名验证、投递重试和失败记录。
- 建立 GitHub Issues 显式映射与幂等写入。
- 关联多次外部运行。

## Capabilities

### New Capabilities

- `external-events` — 外部事件，覆盖R12 扩展。

### Modified Capabilities

无。

## Impact

涉及事件收发、SQLite 事件表、GitHub Issues 和外部事件适配器。本次范围不含内置任务执行器与自动关闭工作项。
