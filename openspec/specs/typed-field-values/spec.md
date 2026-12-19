# typed-field-values Specification

## Purpose

保证各类字段按类型校验、保存和回读。单选、多选、数值、日期等字段遵循各自的取值约束，写入失败时保留原值与版本。

## Requirements

### Requirement: 实现文本、数字、日期、布尔和 HTTP(S) 链接读写

系统 SHALL 实现文本、数字、日期、布尔和 HTTP(S) 链接读写。

#### Scenario: 分别写入零、false、有效日期、文本及 HTTPS 地址后批量查询

- **WHEN** 分别写入零、false、有效日期、文本及 HTTPS 地址后批量查询
- **THEN** 五个值按原类型返回，非法日期和非 HTTP(S) 链接被拒绝。

### Requirement: 实现单选、多选替换与项目隔离

系统 SHALL 实现单选、多选替换与项目隔离。

#### Scenario: 多选包含重复项和一个外部项目选项

- **WHEN** 多选包含重复项和一个外部项目选项
- **THEN** 整次拒绝且不改版本，移除非法项后重复值只存一次。

### Requirement: 支持清除可选字段并保护必填值

系统 SHALL 支持清除可选字段并保护必填值。

#### Scenario: 清除值为 false 的字段并尝试清除状态

- **WHEN** 清除值为 false 的字段并尝试清除状态
- **THEN** 布尔值变为未设置，状态保持原值并返回校验错误。
