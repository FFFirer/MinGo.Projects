# P0-19 版本冲突与草稿保护

## Why

旧流程强制展示版本比较。

## What Changes

- 以保留输入和手动重新加载替换冲突对比与重提。
- 保留 If-Match、412 快照与 SSE 授权，暂停自动提交，明确放弃输入后读取最新版本。


## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `live-updates` 取消比较和重提，改为保留输入并提示重新加载。

## Impact

涉及App.tsx、DetailDrawer.tsx、P3 回归。前置变更编号见[实施计划](../../../../docs/plan/p5-ui.md)，本项依赖为P0-14。
