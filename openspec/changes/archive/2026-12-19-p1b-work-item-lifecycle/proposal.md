## Why

工作项缺少可引用的项目内编号，多个客户端同时编辑可能覆盖数据。

**1B 工作项生命周期** · [实施路线图](../../../../docs/plan/roadmap.md) · [需求 R02、R10](../../../../docs/design/product.md)

前置工作包括[1A](../2026-12-19-p1a-project-lifecycle/proposal.md)。

## What Changes

- 回填项目内编号和 Rank 并实现并发分配。
- 增加正文、详情和局部 PATCH。
- 为系统属性和字段写入统一校验版本。
- 实现归档及恢复命令。

## Capabilities

### New Capabilities

- `work-item-lifecycle` — 工作项生命周期，覆盖R02、R10。

### Modified Capabilities

无。

## Impact

涉及WorkItem、SQLite 唯一索引、工作项 API、现有 Web 写请求和冒烟测试。**BREAKING** 写入需要 If-Match→同步升级字段选择器与测试客户端，缺失返回 428。本次范围不含跨项目移动。
