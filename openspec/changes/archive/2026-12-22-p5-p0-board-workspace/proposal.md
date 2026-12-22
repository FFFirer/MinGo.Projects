# P0-11 看板布局与移动

## Why

分组与卡片信息层级不清。

## What Changes

- 使用约 320px 浅灰列、白色卡片和对应深色层次。
- 列头显示状态圆点、名称、数量及菜单，保留空列、未设置列、键盘移动和拖动落点。


## Capabilities

### New Capabilities

- `board-workspace` 看板布局与移动。

### Modified Capabilities

无。

## Impact

涉及BoardView.tsx、board-moves 回归。前置变更编号见[实施计划](../../../../docs/plan/p5-ui.md)，本项依赖为P0-05。
