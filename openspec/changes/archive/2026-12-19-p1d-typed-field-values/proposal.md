## Why

现有字段值只能持有一个选项，无法表示日期、估算或标签。

**1D 类型化字段读写** · [实施路线图](../../../../docs/plan/roadmap.md) · [需求 R03](../../../../docs/design/product.md)

前置工作包括[1B](../2026-12-19-p1b-work-item-lifecycle/proposal.md)、[1C](../2026-12-19-p1c-field-definitions/proposal.md)。

## What Changes

- 实现文本、数字、日期、布尔和 HTTP(S) 链接读写。
- 实现单选、多选替换与项目隔离。
- 支持清除可选字段并保护必填值。

## Capabilities

### New Capabilities

- `typed-field-values` — 类型化字段读写，覆盖R03。

### Modified Capabilities

无。

## Impact

涉及FieldValue、关联表、字段 PUT 与 DELETE、批量读取接口。本次范围不含User 仅保留契约，成员校验交给 3A。
