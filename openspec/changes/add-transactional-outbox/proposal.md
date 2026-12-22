## Why

Events.cs 仅向进程内订阅者推送，提交后进程退出可能丢失变更通知。

## What Changes

**BREAKING** 移除业务层直接发布路径，所有项目通知统一由 Outbox 分发。

将现有项目变更通知写入 SQLite Outbox，以后台分发替换业务层直接发布。

## Capabilities

### New Capabilities

- `transactional-outbox` — 事务性 Outbox

### Modified Capabilities

无。

## Impact

ProjectsDb、业务写入路径、Events、托管服务、Web 订阅及运维说明。沿用个人令牌与账户当前权限一致的策略，暂不引入 Workspace 实体。
