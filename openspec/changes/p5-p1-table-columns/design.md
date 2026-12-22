# 表格列拖动与调宽

## Context

调整列宽需要即时看到结果。本项在TableView.tsx、ViewSettingsDialog.tsx落实，前置为P0-10、P0-13。

## Goals / Non-Goals

拖动表头排序并拖动边缘调整宽度。保留现有授权和存量数据，范围限于表格列拖动与调宽。

## Decisions

复用 columns 配置，保留现有键盘可达设置入口，区分拖动和点击排序。

调整后显式保存时，刷新恢复目标顺序与宽度，其他视图不变。沿用现有 SolidJS 状态与路由，复用公共控件，避免重复注册事件。

## Risks / Trade-offs

未保存即离开时，恢复基线，不改字段定义和工作项顺序。
