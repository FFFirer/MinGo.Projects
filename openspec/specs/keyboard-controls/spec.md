# keyboard-controls Specification

## Purpose

本规格定义keyboard-controls能力的现行行为与验收边界，作为产品实现、自动化回归和后续增量提案的共同基线。系统应支持 Esc、Enter、F2、Tab、Ctrl+Enter 和有保存上下文时的 Ctrl+S。由最内层可见编辑器处理，菜单、Tooltip 和帮助页显示对应按键，不绑定全局单键。

## Requirements
### Requirement: 基础快捷键与帮助

系统 SHALL 支持 Esc、Enter、F2、Tab、Ctrl+Enter 和有保存上下文时的 Ctrl+S。由最内层可见编辑器处理，菜单、Tooltip 和帮助页显示对应按键，不绑定全局单键。

#### Scenario: 在评论框按 Ctrl+Enter

- **WHEN** 在评论框按 Ctrl+Enter
- **THEN** 只提交当前评论一次，Esc 先关闭顶层浮层并恢复焦点。

#### Scenario: 中文输入法正在选词

- **WHEN** 中文输入法正在选词
- **THEN** 回车不意外创建或提交。
