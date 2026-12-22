# P0-06 设置侧栏与路由

## Why

管理类页面需要稳定定位。

## What Changes

- 三类设置共用同底色侧栏、独立 URL 和返回入口。
- 整体最大宽 1280px、侧栏 220px，浅灰选中与左强调线，每组独立保存，旧管理链接保留可达入口。


## Capabilities

### New Capabilities

- `settings-shell` 设置侧栏与路由。

### Modified Capabilities

无。

## Impact

涉及main.tsx、AdminPage.tsx、SettingsDialog.tsx。前置变更编号见[实施计划](../../../../docs/plan/p5-ui.md)，本项依赖为P0-05。
