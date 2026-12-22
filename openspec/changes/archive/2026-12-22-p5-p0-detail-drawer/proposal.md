# P0-14 自适应详情与属性编辑

## Why

不同宽度需要不同阅读布局。

## What Changes

- 窄抽屉纵排属性，宽面板右置属性，手机全屏。
- 常用属性常驻，低频空属性可展开，标题与属性失焦保存，保留父子关系、评论与活动。


## Capabilities

### New Capabilities

- `detail-drawer` 自适应详情与属性编辑。

### Modified Capabilities

无。

## Impact

涉及DetailDrawer.tsx、App.tsx。前置变更编号见[实施计划](../../../../docs/plan/p5-ui.md)，本项依赖为P0-13。
