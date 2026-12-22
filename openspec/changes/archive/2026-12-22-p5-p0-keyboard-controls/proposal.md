# P0-16 基础快捷键与帮助

## Why

编辑和浮层快捷键易相互抢占。

## What Changes

- 支持 Esc、Enter、F2、Tab、Ctrl+Enter 和有保存上下文时的 Ctrl+S。
- 由最内层可见编辑器处理，菜单、Tooltip 和帮助页显示对应按键，不绑定全局单键。


## Capabilities

### New Capabilities

- `keyboard-controls` 基础快捷键与帮助。

### Modified Capabilities

无。

## Impact

涉及公共控件、TableView.tsx、DetailDrawer.tsx。前置变更编号见[实施计划](../../../../docs/plan/p5-ui.md)，本项依赖为P0-08、P0-14、P0-15。
