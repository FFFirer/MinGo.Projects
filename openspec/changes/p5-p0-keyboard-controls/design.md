# 基础快捷键与帮助

## Context

编辑和浮层快捷键易相互抢占。本项在公共控件、TableView.tsx、DetailDrawer.tsx落实，前置为P0-08、P0-14、P0-15。

## Goals / Non-Goals

支持 Esc、Enter、F2、Tab、Ctrl+Enter 和有保存上下文时的 Ctrl+S。保留现有授权和存量数据，范围限于基础快捷键与帮助。

## Decisions

由最内层可见编辑器处理，菜单、Tooltip 和帮助页显示对应按键，不绑定全局单键。

在评论框按 Ctrl+Enter时，只提交当前评论一次，Esc 先关闭顶层浮层并恢复焦点。沿用现有 SolidJS 状态与路由，复用公共控件，避免重复注册事件。

## Risks / Trade-offs

中文输入法正在选词时，回车不意外创建或提交。
