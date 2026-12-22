## Context

Moves.cs 修改 WorkItem.Rank，导致两个保存视图的手动顺序相互影响。

## Goals / Non-Goals

为保存视图独立保存顺序，表格、看板和工具按同一视图上下文查询和移动。

不调整 Token 授权范围，不引入 Workspace 实体。

## Decisions

新增 ViewItemPosition，以 ViewId、WorkItemId 为唯一键。迁移时按项目 Rank 和 ID 为每个已有视图写入初始位置，校验后删除 WorkItem.Rank。新视图按创建时间和 ID 初始化，新增项在各视图末尾追加。

手动移动必须指定 viewId，未指定视图的查询默认按创建时间和 ID 排序。查询游标绑定视图和顺序版本。移动验证项目、相邻项、If-Match 及顺序版本，间距耗尽仅重排本视图，删除视图级联清理。

## Risks / Trade-offs

逐视图维护位置增加写入量，需测试大项目。分组字段属于工作项，跨列变更仍在所有视图可见。
