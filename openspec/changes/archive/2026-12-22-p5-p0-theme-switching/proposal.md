# P0-02 主题与偏好

## Why

现有样式固定浅色。

## What Changes

- 提供浅色、深色和跟随系统，按账户记忆。
- 登录前跟随系统，同步首屏色彩，复用语义变量并监听系统变化。


## Capabilities

### New Capabilities

- `theme-switching` 主题与偏好。

### Modified Capabilities

无。

## Impact

涉及layout.ts、style.css、Auth.tsx。前置变更编号见[实施计划](../../../../docs/plan/p5-ui.md)，本项依赖为P0-01。
