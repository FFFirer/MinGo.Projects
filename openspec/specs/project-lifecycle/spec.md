# project-lifecycle Specification

## Purpose

规定项目的创建、更新、归档和恢复行为。归档项目应保留原有数据，阻止常规写入，并允许有权限的成员恢复使用。

## Requirements

### Requirement: 分离项目用例并公开详情与更新契约

系统 SHALL 分离项目用例并公开详情与更新契约。

#### Scenario: 创建项目后修改名称和 Markdown 描述，再按 ID 查询

- **WHEN** 创建项目后修改名称和 Markdown 描述，再按 ID 查询
- **THEN** 返回新名称和原始描述，字段和工作项 ID 保持不变。

### Requirement: 实现归档过滤及写入保护

系统 SHALL 实现归档过滤及写入保护。

#### Scenario: 归档项目后直接创建工作项或更新字段值

- **WHEN** 归档项目后直接创建工作项或更新字段值
- **THEN** 普通列表隐藏项目，两个写请求均失败且数据不变。

### Requirement: 增加恢复操作并保留原型数据

系统 SHALL 增加恢复操作并保留原型数据。

#### Scenario: 从初始迁移升级含任务的库，再归档和恢复项目

- **WHEN** 从初始迁移升级含任务的库，再归档和恢复项目
- **THEN** 原项目默认处于活动状态，恢复后任务和状态配置完整。
