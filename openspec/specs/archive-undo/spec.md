# archive-undo Specification

## Purpose
TBD - created by archiving change p5-p1-archive-undo. Update Purpose after archive.
## Requirements
### Requirement: 归档快捷撤销

系统 SHALL 归档成功的轻提示提供撤销。使用归档响应的最新版本调用恢复操作，防重复提交，重新执行当前查询。

#### Scenario: 点击撤销

- **WHEN** 点击撤销
- **THEN** 恢复同一编号并按当前筛选显示。

#### Scenario: 期间版本变化或权限撤销

- **WHEN** 期间版本变化或权限撤销
- **THEN** 拒绝强制恢复，提示刷新且不展示虚假成功。
