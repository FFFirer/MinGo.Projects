## Why

手动冒烟只覆盖一个项目，视图不一致和窄屏问题容易遗漏。

**2E 体验回归** · [实施路线图](../../../../docs/plan/roadmap.md) · [需求 R01–R07](../../../../docs/design/product.md)

前置工作包括[2D](../2026-12-19-p2d-board-moves/proposal.md)。

## What Changes

- 建立研发和内容双项目端到端夹具。
- 固化表格与两份看板的一致性断言。
- 覆盖桌面、窄屏、空态和键盘焦点。

## Capabilities

### New Capabilities

- `experience-regression` — 体验回归，覆盖R01–R07。

### Modified Capabilities

无。

## Impact

涉及tests 浏览器套件、隔离数据库与本地验证说明。本次范围不含引入生产数据或固定像素截图门禁。
