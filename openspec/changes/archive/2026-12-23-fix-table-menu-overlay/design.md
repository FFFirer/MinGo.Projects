## Context

`.table-scroll` 的 `overflow-x: auto` 使纵向 overflow 也计算为 auto，后代绝对定位菜单因此受到裁剪，增加 z-index 无法突破裁剪边界。

## Decisions

- 业务组件保留开关及动作；公共 AnchoredMenu 使用 body Portal + fixed，以按钮视口坐标定位。
- 菜单与按钮间距 4px、可视视口边距 8px，下方不足时向上展开，过高内容内部滚动；监听窗口、visualViewport 和菜单尺寸变化。
- 祖先滚动或外部点击关闭，Esc 恢复触发按钮焦点，方向键及 Home/End 导航；清理事件和观察器。
- Portal 后从原触发按钮查找表格行，避免依赖菜单的 DOM 祖先，也避免把即将卸载的菜单项用作详情返回焦点目标。
- 全局顺序为导航 40、浮层关闭层 55、菜单 60、抽屉 70、弹窗 80、通知 100；模态容器内的浮层使用自己的宿主。

## Validation

已通过 `pnpm --dir web build`、`node tests/e2e/run.mjs --anchored-menu` 和完整 `node tests/e2e/run.mjs`。专项覆盖单行表格边界外命中测试、390/1440 宽度、浅深主题、底部翻转、320px 缩放、横向滚动、触屏及编辑/详情焦点恢复。

统一规则见 `docs/design/overlays.md`。不引入外部浮层库；当前组件面向页面层菜单，模态内菜单须遵循对应宿主边界。
