# 设计系统与公共组件

## Context

各页面控件样式分散。本项在style.css、公共组件、组件规范落实，前置为无。

## Goals / Non-Goals

统一语义变量及 SolidJS 控件，保留 Tailwind 4、DaisyUI 5 和 Lucide。保留现有授权和存量数据，范围限于设计系统与公共组件。

## Decisions

使用本地 Inter、系统中文字体、单色几何 Logo 与 favicon，正文 14px、按钮高 32px、控件圆角 6px、卡片 8px、弹窗 12px。

打开登录页与工作区时，黑白灰为主，主要操作黑白反转，链接与焦点用蓝色，图标默认 16px。沿用现有 SolidJS 状态与路由，复用公共控件，避免重复注册事件。

## Risks / Trade-offs

断开外网时，字体和图标可用，无外部 CDN 依赖。
