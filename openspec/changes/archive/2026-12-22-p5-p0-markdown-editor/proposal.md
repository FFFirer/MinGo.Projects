# P0-15 Markdown 编写与预览

## Why

长文本需要明确提交和安全预览。

## What Changes

- 描述与评论共享编写、预览和格式工具栏，显式提交。
- 统一渲染标题、强调、列表、引用、代码高亮、表格和任务清单，禁用原始 HTML 并限制链接协议。


## Capabilities

### New Capabilities

- `markdown-editor` Markdown 编写与预览。

### Modified Capabilities

无。

## Impact

涉及markdown.ts、DetailDrawer.tsx。前置变更编号见[实施计划](../../../../docs/plan/p5-ui.md)，本项依赖为P0-14。
