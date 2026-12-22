# 设置页外壳全宽布局

## Why

设置页外壳的最大宽限制让内容在宽视口下被压在屏幕中央，与“设置页占满可用宽度”的预期不符；设置页内的错误态与系统管理的整页外壳还额外受 680px 限宽约束，布局口径不统一。

## What Changes

- 移除 `.settings-shell` 的最大宽与居中留白，个人设置、项目设置、系统管理三类页面铺满视口宽度，侧栏仍为 220px
- 设置页内的错误态占满内容列，系统管理的加载态与无权态整页铺满
- 同步更新 `settings-shell` 规格、[P5 使用说明](../../../docs/guides/p5-ui.md) 与 P0-06 验收记录，并重新生成 1280×720 项目设置截图

## Capabilities

### New Capabilities

无

### Modified Capabilities

- `settings-shell` 设置侧栏与路由的外壳宽度口径

## Impact

涉及 `web/src/style.css`、`web/src/AdminPage.tsx`、`tests/e2e/run.mjs`（设置壳断言）、[P5 使用说明](../../../docs/guides/p5-ui.md) 与 [P5 验证记录](../../../docs/quality/p5-verification.md)。前置为 P0-06。
