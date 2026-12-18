# OpenSpec 提案索引

[路线图](roadmap.md) · [产品设计](../design/product.md)

每个工作包对应一份可独立评审的变更。建议从 [1A 项目生命周期](../../openspec/changes/p1a-project-lifecycle/proposal.md) 开始。前置列用于安排实施顺序，OpenSpec 的文档完成状态不代表功能已交付。

| 工作包与提案 | 需求 | 前置 | 设计与验收 |
| --- | --- | --- | --- |
| [1A 项目生命周期](../../openspec/changes/p1a-project-lifecycle/proposal.md) | R01 | 本地原型 | [设计](../../openspec/changes/p1a-project-lifecycle/design.md) · [规格](../../openspec/changes/p1a-project-lifecycle/specs/project-lifecycle/spec.md) · [任务](../../openspec/changes/p1a-project-lifecycle/tasks.md) |
| [1B 工作项生命周期](../../openspec/changes/p1b-work-item-lifecycle/proposal.md) | R02、R10 | 1A | [设计](../../openspec/changes/p1b-work-item-lifecycle/design.md) · [规格](../../openspec/changes/p1b-work-item-lifecycle/specs/work-item-lifecycle/spec.md) · [任务](../../openspec/changes/p1b-work-item-lifecycle/tasks.md) |
| [1C 字段定义](../../openspec/changes/p1c-field-definitions/proposal.md) | R03 | 1A | [设计](../../openspec/changes/p1c-field-definitions/design.md) · [规格](../../openspec/changes/p1c-field-definitions/specs/field-definitions/spec.md) · [任务](../../openspec/changes/p1c-field-definitions/tasks.md) |
| [1D 类型化字段读写](../../openspec/changes/p1d-typed-field-values/proposal.md) | R03 | 1B、1C | [设计](../../openspec/changes/p1d-typed-field-values/design.md) · [规格](../../openspec/changes/p1d-typed-field-values/specs/typed-field-values/spec.md) · [任务](../../openspec/changes/p1d-typed-field-values/tasks.md) |
| [1E 统一查询](../../openspec/changes/p1e-project-query/proposal.md) | R04 | 1D | [设计](../../openspec/changes/p1e-project-query/design.md) · [规格](../../openspec/changes/p1e-project-query/specs/project-query/spec.md) · [任务](../../openspec/changes/p1e-project-query/tasks.md) |
| [1F MCP 工具契约](../../openspec/changes/p1f-mcp-contract/proposal.md) | R12 | 1C 起草，1E 联测 | [设计](../../openspec/changes/p1f-mcp-contract/design.md) · [规格](../../openspec/changes/p1f-mcp-contract/specs/mcp-contract/spec.md) · [任务](../../openspec/changes/p1f-mcp-contract/tasks.md) |
| [2A 视图与导航](../../openspec/changes/p2a-saved-views/proposal.md) | R05 | 1E | [设计](../../openspec/changes/p2a-saved-views/design.md) · [规格](../../openspec/changes/p2a-saved-views/specs/saved-views/spec.md) · [任务](../../openspec/changes/p2a-saved-views/tasks.md) |
| [2B 表格与详情](../../openspec/changes/p2b-table-editing/proposal.md) | R02、R03、R06 | 1D、2A | [设计](../../openspec/changes/p2b-table-editing/design.md) · [规格](../../openspec/changes/p2b-table-editing/specs/table-editing/spec.md) · [任务](../../openspec/changes/p2b-table-editing/tasks.md) |
| [2C 查询工具栏](../../openspec/changes/p2c-query-toolbar/proposal.md) | R04、R05 | 2A | [设计](../../openspec/changes/p2c-query-toolbar/design.md) · [规格](../../openspec/changes/p2c-query-toolbar/specs/query-toolbar/spec.md) · [任务](../../openspec/changes/p2c-query-toolbar/tasks.md) |
| [2D 看板移动](../../openspec/changes/p2d-board-moves/proposal.md) | R07 | 2B、2C | [设计](../../openspec/changes/p2d-board-moves/design.md) · [规格](../../openspec/changes/p2d-board-moves/specs/board-moves/spec.md) · [任务](../../openspec/changes/p2d-board-moves/tasks.md) |
| [2E 体验回归](../../openspec/changes/p2e-experience-regression/proposal.md) | R01–R07 | 2D | [设计](../../openspec/changes/p2e-experience-regression/design.md) · [规格](../../openspec/changes/p2e-experience-regression/specs/experience-regression/spec.md) · [任务](../../openspec/changes/p2e-experience-regression/tasks.md) |
| [3A 身份与授权](../../openspec/changes/p3a-project-access/proposal.md) | R08 | 1A、1D | [设计](../../openspec/changes/p3a-project-access/design.md) · [规格](../../openspec/changes/p3a-project-access/specs/project-access/spec.md) · [任务](../../openspec/changes/p3a-project-access/tasks.md) |
| [3B 协作记录](../../openspec/changes/p3b-collaboration-history/proposal.md) | R09 | 3A、2B | [设计](../../openspec/changes/p3b-collaboration-history/design.md) · [规格](../../openspec/changes/p3b-collaboration-history/specs/collaboration-history/spec.md) · [任务](../../openspec/changes/p3b-collaboration-history/tasks.md) |
| [3C 多端一致性](../../openspec/changes/p3c-live-updates/proposal.md) | R10 | 1B、3A、2D | [设计](../../openspec/changes/p3c-live-updates/design.md) · [规格](../../openspec/changes/p3c-live-updates/specs/live-updates/spec.md) · [任务](../../openspec/changes/p3c-live-updates/tasks.md) |
| [3D 自托管发布](../../openspec/changes/p3d-self-hosting/proposal.md) | R11 | 2E、3B、3C | [设计](../../openspec/changes/p3d-self-hosting/design.md) · [规格](../../openspec/changes/p3d-self-hosting/specs/self-hosting/spec.md) · [任务](../../openspec/changes/p3d-self-hosting/tasks.md) |
| [4A Agent 与 CLI](../../openspec/changes/p4a-agent-access/proposal.md) | R12 | 1F、3A、3B、3C、3D | [设计](../../openspec/changes/p4a-agent-access/design.md) · [规格](../../openspec/changes/p4a-agent-access/specs/agent-access/spec.md) · [任务](../../openspec/changes/p4a-agent-access/tasks.md) |
| [4B 外部事件](../../openspec/changes/p4b-external-events/proposal.md) | R12 扩展 | 3B、3D | [设计](../../openspec/changes/p4b-external-events/design.md) · [规格](../../openspec/changes/p4b-external-events/specs/external-events/spec.md) · [任务](../../openspec/changes/p4b-external-events/tasks.md) |
| [4C 日期路线图](../../openspec/changes/p4c-timeline-view/proposal.md) | R04、R05 扩展 | 2A、2B、2C | [设计](../../openspec/changes/p4c-timeline-view/design.md) · [规格](../../openspec/changes/p4c-timeline-view/specs/timeline-view/spec.md) · [任务](../../openspec/changes/p4c-timeline-view/tasks.md) |
| [4D 可选能力评估](../../openspec/changes/p4d-extension-evaluation/proposal.md) | R01、R03、R04、R05 扩展 | 收集反馈 | [设计](../../openspec/changes/p4d-extension-evaluation/design.md) · [规格](../../openspec/changes/p4d-extension-evaluation/specs/extension-evaluation/spec.md) · [任务](../../openspec/changes/p4d-extension-evaluation/tasks.md) |

1A 完成后，1B 和 1C 可并行。1D 完成后，3A 可以与后续查询和界面开发并行。P4 按需启动，4D 仅产出评估和立项建议。

在仓库根目录执行 `openspec validate --changes --strict` 校验全部活动提案。执行 `openspec status --change p1a-project-lifecycle` 查看首个工作包的文档状态。
