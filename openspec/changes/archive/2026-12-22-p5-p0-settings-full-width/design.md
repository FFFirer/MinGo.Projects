# 设置页外壳全宽布局

## Context

P0-06 把设置页统一为侧栏加内容的整页布局，外壳最大宽 1280px 且居中。实际使用中设置页的所有布局都应占满可用宽度：1280×720 视口下 1280px 的上限恰好等于视口宽度，内容被压在屏幕中央；设置页内的错误态与系统管理的整页外壳还额外受 `.error-state` 与 `.simple-page` 的 680px 限宽约束。

## Goals / Non-Goals

Goals: 三类设置页面（个人设置、项目设置、系统管理）铺满视口宽度；设置页内所有区块与整页外壳口径一致；窄屏仍为单列全宽且无横向溢出。

Non-Goals: 不改侧栏宽度（保持 220px）、不改设置分组结构与路由、不改工作区与项目列表的宽度口径、不改 `/admin` 旧管理入口页与 404 页的窄版式。

## Decisions

移除 `.settings-shell` 的 `max-width` 与 `margin: 0 auto`，宽度改由父级 `.settings-page` 决定，内容列用 `minmax(0, 1fr)` 自适应铺满剩余空间。

`.error-state` 与 `.simple-page` 的限宽为跨页面共用，不整体改动，改为在设置作用域内覆盖：`.settings-content .error-state` 去掉最大宽与自动外边距；系统管理的加载态与无权态新增 `.settings-page-shell` 类覆盖 `.simple-page` 的最大宽。

浏览器回归原断言硬编码 `maxWidth === "1280px"`，改为断言无最大宽且外壳宽度等于 `document.documentElement.clientWidth`、左边距为 0，使“全宽”成为可回归的验收条件。

## Risks / Trade-offs

宽视口下设置表单会被拉宽，字段可用宽度变大；窄屏单列布局与设置分组结构不受影响。
