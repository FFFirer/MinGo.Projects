# P1-11 项目统计与最近更新排序

## Why

当前 Project 缺少汇总值。

## What Changes

- 项目列表展示未归档工作项数、成员数与最近更新时间。
- 对授权项目批量聚合，以项目及工作项业务变更的最近时间降序，定义旧数据回填与并列稳定顺序。


## Capabilities

### New Capabilities

- `project-metrics` 项目统计与最近更新排序。

### Modified Capabilities

无。

## Impact

涉及App.tsx、api.ts、项目列表读模型。前置变更编号见[实施计划](../../../docs/plan/p5-ui.md)，本项依赖为P0-04。
