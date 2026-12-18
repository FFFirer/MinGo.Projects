## Context

**1D 类型化字段读写** · [实施路线图](../../../docs/plan/roadmap.md) · [需求 R03](../../../docs/design/product.md)

前置工作包括[1B](../p1b-work-item-lifecycle/proposal.md)、[1C](../p1c-field-definitions/proposal.md)。

现有字段值只能持有一个选项，无法表示日期、估算或标签。涉及FieldValue、关联表、字段 PUT 与 DELETE、批量读取接口。

## Goals / Non-Goals

- 目标为实现文本、数字、日期、布尔和 HTTP(S) 链接读写、实现单选、多选替换与项目隔离、支持清除可选字段并保护必填值。
- 范围外包括User 仅保留契约，成员校验交给 3A。

## Decisions

按类型存储标量，用关联表保存多选并去重，支持 EF 按类型过滤。读取按工作项集合批量装配。

## Risks / Trade-offs

类型混用导致错误比较→写入先校验字段归属、类型和选项，再更新工作项版本。

## Verification

- 分别写入零、false、有效日期、文本及 HTTPS 地址后批量查询时，验证五个值按原类型返回，非法日期和非 HTTP(S) 链接被拒绝。
- 多选包含重复项和一个外部项目选项时，验证整次拒绝且不改版本，移除非法项后重复值只存一次。
- 清除值为 false 的字段并尝试清除状态时，验证布尔值变为未设置，状态保持原值并返回校验错误。

## Migration Plan

先备份 SQLite 并记录迁移版本。在空库和上一版本的副本应用增量迁移，核对原有项目、工作项与选项引用，再部署应用。升级失败时停止写入，恢复备份和匹配的应用版本。
