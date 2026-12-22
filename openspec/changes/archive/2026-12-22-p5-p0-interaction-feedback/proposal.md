# P0-17 操作反馈与空状态

## Why

提示过多会打断连续操作。

## What Changes

- 统一静默保存、轻提示、旋转加载、重试、空状态及分级确认。
- 空表保留新增行，空看板保留列，无结果可重置，404 和无权可返回。菜单 120ms、抽屉 200ms、弹窗 150ms，支持减少动画。


## Capabilities

### New Capabilities

- `interaction-feedback` 操作反馈与空状态。

### Modified Capabilities

无。

## Impact

涉及公共反馈组件、路由错误页与各页面。前置变更编号见[实施计划](../../../../docs/plan/p5-ui.md)，本项依赖为P0-01。
