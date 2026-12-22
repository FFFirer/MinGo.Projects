# 实施验证

- `pnpm --dir web build`：通过（TypeScript 检查与 Vite 构建）。
- `openspec validate remove-board-drag --strict`：通过。
- `git diff --check`：通过。
- P5 单元用例：通过。
- 浏览器定向回归：通过初始化/登录、scenarioP5BoardQuickCreate 和 scenarioBoard。
  - 无/有显式排序、同列卡片、跨列卡片与空列的 dragstart/dragover/drop/dragend 均无移动请求，界面顺序及服务端工作项保持不变。
  - 卡片无可拖动属性或拖动手柄，列菜单仍正常。
  - 卡片无上移/下移按钮、跨列选择器移动、刷新持久化、显式排序禁用、版本冲突回滚通过。
  - 现有列菜单、详情打开、快速创建与失败重试用例通过。

测试新增至 `tests/e2e/run.mjs`，替换原来要求拖放成功的用例。通常可用 `node tests/e2e/run.mjs` 执行完整套件；本次完整入口在服务端构建阶段遇到运行中 Projects 进程锁定输出文件，浏览器阶段尚未开始。因此实际定向回归使用临时脚本：服务端 `dotnet build server -o <临时目录>`，从临时目录启动独立数据库的服务，执行上述场景且不重生成截图。定向回归成功后删除临时脚本；未运行其余完整套件场景。

`isolate-view-order` 仍是独立待实施变更；本次保留原 onMove/API 调用链，没有修改其视图上下文契约。

用户补充范围（移除上下位置调整）已实施：删除上下移动按钮、图标、moveWithin 与回调参数。重新执行前端构建、P5 单元用例及隔离浏览器看板回归，全部通过；OpenSpec 严格校验和 diff 格式检查通过。
