## Context

`BoardView.tsx` 通过 HTML DragEvent、dataTransfer、draggingId 和列/卡片放置回调实现拖动。上移/下移按钮与跨列选择器独立调用同一 onMove 回调。卡片的 GripVertical 是拖动手柄，但列菜单也使用该图标，不能直接删除整个图标导入。`.drag-handle` 样式位于 `style.css`。

## Goals / Non-Goals

**Goals:**
- 完整移除看板同列及跨列拖动入口、处理逻辑和视觉提示。
- 移除上下移动控件和同列排序逻辑，保留跨列选择器、键盘可操作性、显式排序限制和移动失败回滚。
- 使规格、使用说明和回归验证与界面保持一致。

**Non-Goals:**
- 不取消跨列移动，不新增替代交互或修改查询返回顺序。
- 不修改服务端移动接口、排序模型、权限策略或其他视图。

## Decisions

1. 删除拖动实现，而非仅设置 draggable=false。移除 dragItemId、draggingId 状态、拖动专用 props、dropOnColumn/dropOnCard 及 JSX 的拖动/放置事件，确保不会留下可触发移动的放置处理器。卡片不再作为可拖动工作项。
2. 删除卡片拖动手柄和仅供其使用的样式；保留列菜单使用的 GripVertical，保持菜单功能。对同名样式先检查引用，避免误删共用样式。
3. 删除 moveWithin、onMoveWithin、ArrowUp/ArrowDown 和卡片索引参数；沿用 moveToColumn 和 onMove，继续执行现有显式排序限制与服务端原子更新。取消整个移动接口会使现有按钮失效，因此不采用。
4. 修改 board-workspace 的完整需求块并加入拖动无写入场景；board-moves 原子移动需求不变，将键盘与手动排序要求替换为键盘跨列移动，仅在实施时清理其 Purpose 中失效的拖动描述，以及 board-workspace Purpose 中的落点描述。使用说明改为按钮/选择器流程。
5. 与 isolate-view-order 的实现独立协调；无论合入先后，保留的 onMove 使用届时有效的视图上下文，禁止重新引入拖动逻辑。

## Risks / Trade-offs

- [习惯拖动的用户需要改用控件] → 保留现有跨列选择器，并同步使用说明。
- [删除图标或回调时误伤列菜单及其他移动入口] → 检查引用并回归菜单、控件移动及键盘操作。
- [只删除 draggable 而遗留放置事件仍能移动] → 删除全部拖动处理链，验证模拟卡片/列 drop 不产生移动请求。

## Migration Plan

随前端发布生效，无数据迁移；回退前端变更即可恢复原交互。实施时更新相关现行规格的 Purpose 与使用说明，不修改历史归档。

## Open Questions

无。范围限定为看板工作项拖动，跨列选择器继续保留，同列上下位置调整已纳入移除范围。
