## Context

**1A 项目生命周期** · [实施路线图](../../../../docs/plan/roadmap.md) · [需求 R01](../../../../docs/design/product.md)

前置工作包括已验证的本地原型。

项目只能新建和列出，已结束的项目仍占据工作区。涉及Program.cs、ProjectsDb、项目 API 与 OpenAPI。

## Goals / Non-Goals

- 目标为分离项目用例并公开详情与更新契约、实现归档过滤及写入保护、增加恢复操作并保留原型数据。
- 范围外包括旧 Wayfinder 数据导入。

## Decisions

将 EF 实体映射为应用层 DTO，让后续工具复用同一套用例。保留现有字段和选项响应，避免破坏原型客户端。

### API 与数据演进

1. 在 server/Domain/Models.cs 为 Project 增加 Description 和 ArchivedAt，已有行分别使用空描述和空时间。保留初始迁移，新增 EF Core 增量迁移。
2. 在 server/Application 建立项目用例与请求、响应 DTO。Program.cs 只负责注册、参数绑定和结果映射。读路径按项目 ID 查询，GET /api/projects 默认只列活动项目，显式指定 archived=true 列出归档项目。
3. GET /api/projects/{id} 返回项目详情。PATCH 同一路径只写入提供的名称和描述。名称沿用原型的去空格和长度规则，空描述用于清除，未知项目返回 404。
4. POST /api/projects/{id}/archive 和 POST /api/projects/{id}/restore 重复调用保持相同结果。归档后保留读取和恢复入口，其他写入返回 409。补充 OpenAPI 响应样例并以 tests/smoke.ps1 验证原有创建流程。

## Risks / Trade-offs

仅在列表隐藏项目会留下直写入口→所有写用例在事务内检查归档标记。

## Verification

- 创建项目后修改名称和 Markdown 描述，再按 ID 查询时，验证返回新名称和原始描述，字段和工作项 ID 保持不变。
- 归档项目后直接创建工作项或更新字段值时，验证普通列表隐藏项目，两个写请求均失败且数据不变。
- 从初始迁移升级含任务的库，再归档和恢复项目时，验证原项目默认处于活动状态，恢复后任务和状态配置完整。

## Migration Plan

先备份 SQLite 并记录迁移版本。在空库和上一版本的副本应用增量迁移，核对原有项目、工作项与选项引用，再部署应用。升级失败时停止写入，恢复备份和匹配的应用版本。
