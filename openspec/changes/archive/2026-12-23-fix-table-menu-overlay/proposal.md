## Why

表格行菜单位于横向滚动容器内，被 overflow 裁剪，手机单行表格中无法完整显示或点击菜单底部。行菜单独立层级也与公共浮层约定不一致。

## What Changes

- 提供通过 Portal 挂载的公共锚定菜单，保留表格内部滚动，避免浮层参与表格布局。
- 统一全局层级变量，支持边缘避让、向上翻转、滚动关闭、键盘操作和焦点恢复。
- 补充浮层设计指南及桌面、手机、触屏和浅深主题回归。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `table-workspace`：行菜单完整显示、视口定位与键盘交互。

## Impact

Web TableView、AnchoredMenu、公共样式、端到端测试、设计文档；不涉及服务端接口或数据库迁移。
