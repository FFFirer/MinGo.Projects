# OpenSpec 提案索引

1B–1F 已于 2026-12-19 归档；2026-12-22 完成补充核验与独立验收，并修复多选清空与空值查询语义，见 [补充验收记录](../quality/p1b-p1f-verification.md)。原归档材料保留。

2A–2E 已于 2026-12-19 归档；2026-12-22 完成补充核验与回归修复，修复保存视图多选空数组筛选校验返回 500 的缺陷，见 [补充核验记录](../quality/p2a-p2e-verification.md)。Codex 独立验收通过。原归档材料保留；现行 2D 已按 `remove-board-drag` 移除卡片拖动与同列手动排序入口。

[路线图](roadmap.md) · [产品设计](../design/product.md)

[P5 前端功能提案索引与实施计划](p5-ui.md) 收录 19 项 P0 核心改造和 14 项 P1 增强功能，逐项列出依赖、设计、规格和验收任务。所有涉及 Web 的变更（含架构改进及后续恢复的 P4）遵循 [P5 联调与验收约定](p5-ui.md#跨提案联调)。已归档材料记录交付时行为，目标行为按对应增量规格切换。

P1–P3 的 15 个工作包已归档，现行规格见 [OpenSpec 规格库](../../openspec/specs)。4A 实现与验证已完成并归档（见 [验证记录](../quality/p4a-verification.md)）；4B 外部事件与 4C 日期路线图已实现、完成验证并于 2026-12-22 归档（见 [外部事件使用说明](../guides/external-events.md)、[日期路线图使用说明](../guides/timeline-view.md)、[4B 验证记录](../quality/p4b-verification.md)、[4C 验证记录](../quality/p4c-verification.md)）；4D 已交付隔离可执行样例与评估报告并于 2026-12-22 归档，未上线候选功能（见 [可选能力评估使用说明](../guides/extension-evaluation.md)、[评估报告](../quality/p4d-extension-evaluation.md)）。P5 P0-01 至 P0-19 已实施并通过回归（见 [P5 使用说明](../guides/p5-ui.md) 与 [P5 验证记录](../quality/p5-verification.md)），已完成独立验收并于 2026-12-22 归档；P0-06 的后续调整“设置页外壳全宽”同日归档。

| 工作包与提案 | 需求 | 前置 | 设计与验收 |
| --- | --- | --- | --- |
| [1A 项目生命周期](../../openspec/changes/archive/2026-12-19-p1a-project-lifecycle/proposal.md) | R01 | 本地原型 | [设计](../../openspec/changes/archive/2026-12-19-p1a-project-lifecycle/design.md) · [规格](../../openspec/changes/archive/2026-12-19-p1a-project-lifecycle/specs/project-lifecycle/spec.md) · [任务](../../openspec/changes/archive/2026-12-19-p1a-project-lifecycle/tasks.md) |
| [1B 工作项生命周期](../../openspec/changes/archive/2026-12-19-p1b-work-item-lifecycle/proposal.md) | R02、R10 | 1A | [设计](../../openspec/changes/archive/2026-12-19-p1b-work-item-lifecycle/design.md) · [规格](../../openspec/changes/archive/2026-12-19-p1b-work-item-lifecycle/specs/work-item-lifecycle/spec.md) · [任务](../../openspec/changes/archive/2026-12-19-p1b-work-item-lifecycle/tasks.md) |
| [1C 字段定义](../../openspec/changes/archive/2026-12-19-p1c-field-definitions/proposal.md) | R03 | 1A | [设计](../../openspec/changes/archive/2026-12-19-p1c-field-definitions/design.md) · [规格](../../openspec/changes/archive/2026-12-19-p1c-field-definitions/specs/field-definitions/spec.md) · [任务](../../openspec/changes/archive/2026-12-19-p1c-field-definitions/tasks.md) |
| [1D 类型化字段读写](../../openspec/changes/archive/2026-12-19-p1d-typed-field-values/proposal.md) | R03 | 1B、1C | [设计](../../openspec/changes/archive/2026-12-19-p1d-typed-field-values/design.md) · [规格](../../openspec/changes/archive/2026-12-19-p1d-typed-field-values/specs/typed-field-values/spec.md) · [任务](../../openspec/changes/archive/2026-12-19-p1d-typed-field-values/tasks.md) |
| [1E 统一查询](../../openspec/changes/archive/2026-12-19-p1e-project-query/proposal.md) | R04 | 1D | [设计](../../openspec/changes/archive/2026-12-19-p1e-project-query/design.md) · [规格](../../openspec/changes/archive/2026-12-19-p1e-project-query/specs/project-query/spec.md) · [任务](../../openspec/changes/archive/2026-12-19-p1e-project-query/tasks.md) |
| [1F MCP 工具契约](../../openspec/changes/archive/2026-12-19-p1f-mcp-contract/proposal.md) | R12 | 1C 起草，1E 联测 | [设计](../../openspec/changes/archive/2026-12-19-p1f-mcp-contract/design.md) · [规格](../../openspec/changes/archive/2026-12-19-p1f-mcp-contract/specs/mcp-contract/spec.md) · [任务](../../openspec/changes/archive/2026-12-19-p1f-mcp-contract/tasks.md) |
| [2A 视图与导航](../../openspec/changes/archive/2026-12-19-p2a-saved-views/proposal.md) | R05 | 1E | [设计](../../openspec/changes/archive/2026-12-19-p2a-saved-views/design.md) · [规格](../../openspec/changes/archive/2026-12-19-p2a-saved-views/specs/saved-views/spec.md) · [任务](../../openspec/changes/archive/2026-12-19-p2a-saved-views/tasks.md) |
| [2B 表格与详情](../../openspec/changes/archive/2026-12-19-p2b-table-editing/proposal.md) | R02、R03、R06 | 1D、2A | [设计](../../openspec/changes/archive/2026-12-19-p2b-table-editing/design.md) · [规格](../../openspec/changes/archive/2026-12-19-p2b-table-editing/specs/table-editing/spec.md) · [任务](../../openspec/changes/archive/2026-12-19-p2b-table-editing/tasks.md) |
| [2C 查询工具栏](../../openspec/changes/archive/2026-12-19-p2c-query-toolbar/proposal.md) | R04、R05 | 2A | [设计](../../openspec/changes/archive/2026-12-19-p2c-query-toolbar/design.md) · [规格](../../openspec/changes/archive/2026-12-19-p2c-query-toolbar/specs/query-toolbar/spec.md) · [任务](../../openspec/changes/archive/2026-12-19-p2c-query-toolbar/tasks.md) |
| [2D 看板移动](../../openspec/changes/archive/2026-12-19-p2d-board-moves/proposal.md) | R07 | 2B、2C | [设计](../../openspec/changes/archive/2026-12-19-p2d-board-moves/design.md) · [规格](../../openspec/changes/archive/2026-12-19-p2d-board-moves/specs/board-moves/spec.md) · [任务](../../openspec/changes/archive/2026-12-19-p2d-board-moves/tasks.md) |
| [2E 体验回归](../../openspec/changes/archive/2026-12-19-p2e-experience-regression/proposal.md) | R01–R07 | 2D | [设计](../../openspec/changes/archive/2026-12-19-p2e-experience-regression/design.md) · [规格](../../openspec/changes/archive/2026-12-19-p2e-experience-regression/specs/experience-regression/spec.md) · [任务](../../openspec/changes/archive/2026-12-19-p2e-experience-regression/tasks.md) |
| [3A 身份与授权](../../openspec/changes/archive/2026-12-19-p3a-project-access/proposal.md) | R08 | 1A、1D | [设计](../../openspec/changes/archive/2026-12-19-p3a-project-access/design.md) · [规格](../../openspec/changes/archive/2026-12-19-p3a-project-access/specs/project-access/spec.md) · [任务](../../openspec/changes/archive/2026-12-19-p3a-project-access/tasks.md) |
| [3B 协作记录](../../openspec/changes/archive/2026-12-19-p3b-collaboration-history/proposal.md) | R09 | 3A、2B | [设计](../../openspec/changes/archive/2026-12-19-p3b-collaboration-history/design.md) · [规格](../../openspec/changes/archive/2026-12-19-p3b-collaboration-history/specs/collaboration-history/spec.md) · [任务](../../openspec/changes/archive/2026-12-19-p3b-collaboration-history/tasks.md) |
| [3C 多端一致性](../../openspec/changes/archive/2026-12-19-p3c-live-updates/proposal.md) | R10 | 1B、3A、2D | [设计](../../openspec/changes/archive/2026-12-19-p3c-live-updates/design.md) · [规格](../../openspec/changes/archive/2026-12-19-p3c-live-updates/specs/live-updates/spec.md) · [任务](../../openspec/changes/archive/2026-12-19-p3c-live-updates/tasks.md) |
| [3D 自托管发布](../../openspec/changes/archive/2026-12-19-p3d-self-hosting/proposal.md) | R11 | 2E、3B、3C | [设计](../../openspec/changes/archive/2026-12-19-p3d-self-hosting/design.md) · [规格](../../openspec/changes/archive/2026-12-19-p3d-self-hosting/specs/self-hosting/spec.md) · [任务](../../openspec/changes/archive/2026-12-19-p3d-self-hosting/tasks.md) |
| [4A Agent 与 CLI](../../openspec/changes/archive/2026-12-22-p4a-agent-access/proposal.md) | R12 | 1F、3A、3B、3C、3D | [设计](../../openspec/changes/archive/2026-12-22-p4a-agent-access/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p4a-agent-access/specs/agent-access/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p4a-agent-access/tasks.md) |
| [4B 外部事件](../../openspec/changes/archive/2026-12-22-p4b-external-events/proposal.md) | R12 扩展 | 3B、3D | [设计](../../openspec/changes/archive/2026-12-22-p4b-external-events/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p4b-external-events/specs/external-events/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p4b-external-events/tasks.md) |
| [4C 日期路线图](../../openspec/changes/archive/2026-12-22-p4c-timeline-view/proposal.md) | R04、R05 扩展 | 2A、2B、2C | [设计](../../openspec/changes/archive/2026-12-22-p4c-timeline-view/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p4c-timeline-view/specs/timeline-view/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p4c-timeline-view/tasks.md) |
| [4D 可选能力评估](../../openspec/changes/archive/2026-12-22-p4d-extension-evaluation/proposal.md) | R01、R03、R04、R05 扩展 | 收集反馈 | [设计](../../openspec/changes/archive/2026-12-22-p4d-extension-evaluation/design.md) · [规格](../../openspec/changes/archive/2026-12-22-p4d-extension-evaluation/specs/extension-evaluation/spec.md) · [任务](../../openspec/changes/archive/2026-12-22-p4d-extension-evaluation/tasks.md) |

## 架构改进提案

六项变更直接切换到目标契约，服务端、Web、CLI、MCP、测试及文档同步更新。保留业务数据迁移，删除历史路由、旧格式解析和临时转发层。

六项均沿用账户等权的个人工具令牌，暂不引入 Workspace 实体。建议先建立接口回归基线，再分模块实施。幂等与 Outbox 可独立交付，合并时验证同一事务内只产生一次业务副作用。P4B 可复用 Outbox。

- [状态语义分类](../../openspec/changes/add-status-category/proposal.md) · [设计](../../openspec/changes/add-status-category/design.md) · [规格](../../openspec/changes/add-status-category/specs/status-category/spec.md) · [任务](../../openspec/changes/add-status-category/tasks.md)
- [视图独立排序](../../openspec/changes/isolate-view-order/proposal.md) · [设计](../../openspec/changes/isolate-view-order/design.md) · [规格](../../openspec/changes/isolate-view-order/specs/view-order/spec.md) · [任务](../../openspec/changes/isolate-view-order/tasks.md)
- [写入幂等](../../openspec/changes/add-write-idempotency/proposal.md) · [设计](../../openspec/changes/add-write-idempotency/design.md) · [规格](../../openspec/changes/add-write-idempotency/specs/write-idempotency/spec.md) · [任务](../../openspec/changes/add-write-idempotency/tasks.md)
- [事务性 Outbox](../../openspec/changes/add-transactional-outbox/proposal.md) · [设计](../../openspec/changes/add-transactional-outbox/design.md) · [规格](../../openspec/changes/add-transactional-outbox/specs/transactional-outbox/spec.md) · [任务](../../openspec/changes/add-transactional-outbox/tasks.md)
- [API 版本与错误契约](../../openspec/changes/version-api-errors/proposal.md) · [设计](../../openspec/changes/version-api-errors/design.md) · [规格](../../openspec/changes/version-api-errors/specs/api-contract-v1/spec.md) · [任务](../../openspec/changes/version-api-errors/tasks.md)
- [应用服务模块化](../../openspec/changes/modularize-application/proposal.md) · [设计](../../openspec/changes/modularize-application/design.md) · [规格](../../openspec/changes/modularize-application/specs/application-modules/spec.md) · [任务](../../openspec/changes/modularize-application/tasks.md)

在仓库根目录执行 `openspec validate --all --strict` 校验现行规格及待定提案。执行 `openspec list` 查看未归档变更。

## 界面缺陷修复

- [表格行菜单浮层修复](../../openspec/changes/archive/2026-12-23-fix-table-menu-overlay/proposal.md)（2026-12-23 已归档）：保留内部滚动并解除菜单裁剪，统一定位、层级及焦点规则，见[浮层设计指南](../design/overlays.md)。
