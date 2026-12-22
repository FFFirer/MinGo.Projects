# P0-18 全站基础响应式适配

## Why

固定导航和数据区在手机上易溢出。

## What Changes

- 适配桌面与窄屏，保留表格和看板原始结构。
- 收纳顶部工具和设置侧栏，数据区内部横向滚动，详情全屏，触屏提供显式菜单。


## Capabilities

### New Capabilities

- `responsive-layout` 全站基础响应式适配。

### Modified Capabilities

无。

## Impact

涉及style.css、导航与浮层。前置变更编号见[实施计划](../../../../docs/plan/p5-ui.md)，本项依赖为P0-07、P0-08、P0-09、P0-10、P0-11、P0-14、P0-17。
