# workspace-navigation Specification

## Purpose

本规格定义workspace-navigation能力的现行行为与验收边界，作为产品实现、自动化回归和后续增量提案的共同基线。系统应改为固定双层顶部导航和工作区独立滚动。上层 48px 放项目搜索下拉、新建、全部项目、视图与账户，下层 44px 放查询和视图工具。

## Requirements
### Requirement: 顶部导航与项目切换

系统 SHALL 改为固定双层顶部导航和工作区独立滚动。上层 48px 放项目搜索下拉、新建、全部项目、视图与账户，下层 44px 放查询和视图工具。

#### Scenario: 经常切换项目

- **WHEN** 经常切换项目
- **THEN** 按项目加载视图，当前视图有 2px 深色下划线，无常驻项目侧栏。

#### Scenario: 视图过多

- **WHEN** 视图过多
- **THEN** 当前标签始终可见，其余可从更多菜单访问。
