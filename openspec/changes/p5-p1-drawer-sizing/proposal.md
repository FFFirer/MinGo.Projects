# P1-03 详情抽屉调宽与记忆

## Why

固定宽度难兼顾正文与列表。

## What Changes

- 支持拖动和键盘调整宽度并按账户记忆。
- 本地存储仅记录偏好宽度，按视口限制有效宽度，联动属性排版。


## Capabilities

### New Capabilities

- `drawer-sizing` 详情抽屉调宽与记忆。

### Modified Capabilities

无。

## Impact

涉及DetailDrawer.tsx、layout.ts。前置变更编号见[实施计划](../../../docs/plan/p5-ui.md)，本项依赖为P0-14。
