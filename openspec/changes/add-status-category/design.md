## Context

当前 Projects.cs 仅为 status 创建可改名的选项，统计和 Agent 无法稳定判断完成状态。

## Goals / Non-Goals

为状态选项增加 StatusCategory，向配置界面、REST 与 MCP 字段发现公开分类。

不调整 Token 授权范围，不引入 Workspace 实体。

## Decisions

为 Choice 增加可空分类，仅 status 可用。内置模板按定义写入 Unstarted、Active、Completed，自定义选项允许四类及未分类，第四类为 Canceled。

保留已有选项 ID 和引用。旧数据一律留空，由可管理字段的用户确认，避免根据名称或位置推断。状态选项写入必须显式提供 statusCategory，允许 null 表示未分类。

## Risks / Trade-offs

未知分类不能计入完成数。分类不触发归档或工作流。
