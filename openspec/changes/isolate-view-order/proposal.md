## Why

Moves.cs 修改 WorkItem.Rank，导致两个保存视图的手动顺序相互影响。

## What Changes

**BREAKING** 删除 WorkItem.Rank，手动移动必须指定 viewId。

为保存视图独立保存顺序，表格、看板和工具按同一视图上下文查询和移动。

## Capabilities

### New Capabilities

- `view-order` — 视图独立排序

### Modified Capabilities

- `board-moves` — 跨列移动按视图位置验证原子更新与冲突回滚。
- `work-item-lifecycle` — 移除项目级 Rank 分配，位置由视图维护。

## Impact

Moves、Query、Views、SQLite、Web 拖动和键盘、MCP 移动。沿用个人令牌与账户当前权限一致的策略，暂不引入 Workspace 实体。
