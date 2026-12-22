## Why

当前 Projects.cs 仅为 status 创建可改名的选项，统计和 Agent 无法稳定判断完成状态。

## What Changes

**BREAKING** 状态选项写入必须显式提供 statusCategory，允许 null 表示未分类。

为状态选项增加 StatusCategory，向配置界面、REST 与 MCP 字段发现公开分类。

## Capabilities

### New Capabilities

- `status-category` — 状态语义分类

### Modified Capabilities

无。

## Impact

字段定义、项目模板、SQLite 迁移、Web 配置和工具契约。沿用个人令牌与账户当前权限一致的策略，暂不引入 Workspace 实体。
