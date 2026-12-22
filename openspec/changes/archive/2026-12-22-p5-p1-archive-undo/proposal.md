# P1-09 归档快捷撤销

## Why

误归档后手动找回成本高。

## What Changes

- 归档成功的轻提示提供撤销。
- 使用归档响应的最新版本调用恢复操作，防重复提交，重新执行当前查询。


## Capabilities

### New Capabilities

- `archive-undo` 归档快捷撤销。

### Modified Capabilities

无。

## Impact

涉及App.tsx、归档恢复接口。前置变更编号见[实施计划](../../../../docs/plan/p5-ui.md)，本项依赖为P0-17、P0-19。
