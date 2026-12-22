## REMOVED Requirements

### Requirement: 支持键盘移动和持久化手动排序
**Reason**: 看板移除上下位置调整，不再提供同列手动排序。
**Migration**: 使用现有查询顺序展示卡片；跨列移动继续使用移动到列选择器。

## ADDED Requirements

### Requirement: 支持键盘跨列移动

系统 SHALL 支持通过键盘操作跨列选择器移动卡片，不提供同列手动排序入口。

#### Scenario: 键盘跨列移动后刷新

- **WHEN** 用户通过键盘操作移动到列选择器，再刷新看板
- **THEN** 卡片仍位于目标列；显式排序下跨列选择器禁用。
