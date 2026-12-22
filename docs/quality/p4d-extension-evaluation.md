# P4D 可选能力评估报告与需求覆盖记录

记录日期：2026-12-22。范围：路线图 P4 工作包 4D（可选能力评估），对应需求 R01、R03、R04、R05 扩展。本项**只交付隔离可执行样例及评估报告**，不在产品中上线项目模板、迭代字段、独立统计模块或轻量自动化，也未开展或虚构用户访谈。

## 证据状态与边界

- **未开展真实用户访谈，未编造任何访谈记录、用户引语或使用频率数据**。本报告仅基于仓库内隔离可执行样例、现有统一查询/日期/视图能力和可复核代码事实。
- 用户价值、受益人群、使用频率、维护成本属于待验证假设；当前均标记为证据缺口，需在真实场景访谈/试用反馈后补充，不应将本报告或 `tests/P4D` 样例误认为产品承诺。
- 隔离样例仅位于 `tests/P4D/Program.cs`（控制台程序，不在服务端注册路由、不增加数据库表、不修改前端）；运行时使用临时 SQLite 库并清理。产品行为未加入任何候选功能。
- 样例执行方式与四项场景说明见 [可选能力评估使用说明](../guides/extension-evaluation.md)。

## 规格要求与覆盖

| 评估要求 / 场景 | 样例实现与验证 | 证据与结论 |
| --- | --- | --- |
| 1. 评估仅复制配置的项目模板；以含成员和历史记录的项目试做模板 | `tests/P4D/Program.cs` `RunTemplateSample` 创建含自定义字段、选项、默认值、3 个视图（含筛选/排序/列/卡片字段/时间轴映射）、成员、工作项、评论历史和工具令牌的隔离项目；样例内 `BuildTemplate` 仅抽取字段/选项/视图并重新生成字段/选项/视图 ID，递归重映射默认值、筛选字段与选项值、排序/分组、列、卡片字段、时间轴日期映射 | 实际输出：`PASS 4D template-only sample: 4 fields, 4 choices, 4 views remapped IDs; 0 items, 0 members, 0 tokens copied`。断言模板无 `items/members/tokens/comments/activities/projects` 键，不含任务标题/正文、成员用户名、项目描述、评论正文、令牌明文/前缀，旧 ID 全部消失；源项目数据未被修改 |
| 2. 评估迭代字段的周期边界；包含相邻周期交界日、未分配项和跨周期任务 | `RunIterationSample` 使用相邻周期 A=2026-12-21..2026-12-27、B=2026-12-28..2027-01-03，覆盖周期交界日、当日单日任务、未分配项、跨周期任务和缺少结束日期任务 | 归属规则：有日期时按开始日期所在周期主归属（仅结束日期时按结束日期）；起止都缺进入“未分配”；边界日只属一个周期；跨周期任务主归属开始周期，同时在重叠周期列表与后续周期结转列表出现但不重复计入主归属；缺失一端标记不完整。实际输出：`boundary day once in A, next day in B, unassigned=1, cross-period=1 with primary=A and rollover list B, missing-end=1` |
| 3. 核对统计与统一查询的一致性；按相同权限和筛选比较分组统计与工作项清单 | `RunStatsSample` 使用真实服务端 `POST /api/projects/{id}/items/query`，以同一 Viewer 账户、同一权限与条件对比未分组清单与按 SingleSelect 分组结果（包含可选字段未设置桶、零计数选项、筛选、归档范围、分页限制、跨项目无权限查询与非成员查询） | 相同权限/筛选下：列表 6 条、分组 `total` 合计 6、工作项 ID 集合一致；筛选优先级 Low 时列表与分组合计均为 3 且 ID 一致；Owner 与 Viewer 对同一项目同一查询结果一致。**记录差异及原因**：(a) 可选 SingleSelect 分组会返回零计数选项 `Gamma=0` 与未设置桶，清单没有对应行（分组维度枚举语义）；(b) `limit=2` 时分组 `total` 仍为完整计数 6，但每组 `items` 受分页限制合计 5 条且存在 `next` 游标，清单同样 `total=6` 而页面 `items=2`（分页/游标语义）；(c) 默认排除归档、`archived:true` 仅归档项，列表与分组一致；(d) 未授权项目返回 404 `project_not_found`，未授权任务不出现在任何列表/分组响应且不计入。实际输出见下方测试结果 |
| 4. 评估轻量自动化的循环保护；两条规则互相触发并重复投递同一事件 | `RunAutomationSample` 在样例内实现最小规则引擎：两规则 `rule-a(next=A → next=B)` 与 `rule-b(next=B → next=A)` 互相触发，并再次投递同一根事件 `evt-root` | **幂等键**：`eventId` 全局去重；规则效果键 `ruleId|itemId|eventId` 去重，重复效果记录 `duplicate_effect` 不落地。**终止条件**：同一根事件链已访问“根事件+规则+目标字段+目标值”检测到重复即 `cycle_detected`；另有 `maxHops=8`、`maxEffectsPerRoot=16` 上限与目标值未变化时的 `noop` 抑制。**审计方案**：追加记录 `applied`（规则、幂等键、根事件 ID、旧/新值、跳数）、`duplicate_event`、`duplicate_effect`、`noop`、`terminated`（原因）；审计不包含凭据和完整业务负载，可按根事件 ID 关联链路。实际输出：2 次唯一效果、`cycle_detected` 终止、重复根事件被忽略且状态不变 |
| 5. 更新 R01、R03、R04、R05 扩展覆盖与使用说明，记录测试结果 | 本文件、[可选能力评估使用说明](../guides/extension-evaluation.md)、产品设计扩展需求、路线图/提案索引更新 | 下方记录实际命令与结果 |

## 隔离样例实际结果

在仓库根目录执行：

```powershell
dotnet run --project tests/P4D
```

```text
PASS 4D template-only sample: 4 fields, 4 choices, 4 views remapped IDs; 0 items, 0 members, 0 tokens copied
PASS 4D iteration sample: boundary day once in A, next day in B, unassigned=1, cross-period=1 with primary=A and rollover list B, missing-end=1
PASS 4D stats consistency sample: list=6, grouped sum=6, IDs equal; differences: zero-count choice group Gamma=0 and unset bucket included, limit=2 grouped page items=5 vs total=6 (per-group pagination), archived excluded by default; unauthorized project returns 404 and is not counted
PASS 4D automation sample: 2 mutually triggering rules terminate via cycle_detected; 2 unique idempotency-keyed effects; duplicate root delivery ignored with audit; termination conditions maxHops=8, cycle detection, no-op suppression and effect dedupe
PASS 4D Extension evaluation isolated sample complete (4 groups)
```

回归检查（2026-12-22 实际执行）：`tests/P1`、`tests/P2`、`tests/P3`、`tests/P4`、`tests/P4B`、`tests/P4C` 均 exit 0；`node tests/e2e/run.mjs` exit 0；`pnpm --dir web build` 成功；`pwsh ./tests/smoke.ps1` PASS；`openspec validate --all --strict` 57 passed / 0 failed；`openspec validate --changes --strict` 23 passed / 0 failed。

## 逐项评估结论（推进 / 暂缓 / 放弃）

以下结论基于当前有限证据；无真实用户反馈前不推进到产品实现。四项彼此独立，任何推进项必须另建 OpenSpec 提案并单独立项。

| 候选能力 | 对应需求 | 结论 | 理由与证据 | 证据缺口 / 立项前置 |
| --- | --- | --- | --- | --- |
| 仅复制配置的项目模板 | R01、R03 扩展 | **暂缓** | 隔离样例证明模板可在不携带任务/成员/令牌的前提下复制字段、选项、视图并安全重映射 ID；但现有替代方式（复制项目/手动配置或复制视图）成本与真实复用频率未测得，ID 重映射维护面较大 | 需真实场景访谈与试用：多久复用一次配置、是否跨团队共享模板、模板更新/版本化与冲突处理需求；未验证用户收益前不投入 |
| 迭代字段的周期边界 | R03、R05 扩展 | **暂缓（倾向暂不新增字段）** | 现有 Date 字段 + 日期路线图可覆盖基础时间安排；样例明确周期归属、交界日与跨周期/未分配/结转规则可行但需要产品级规则定义，且当前无 Iteration 实体/强制周期语义 | 需确认真实团队是否需要固定周期、周期结转/容量/统计口径，以及与现有 Date 字段的优先级；若仅展示周/周期，可先评估基于日期字段的轻量视图而非新增字段 |
| 分组统计与统一查询一致性 | R04、R05 扩展 | **不新增独立统计模块（继续使用统一查询分组）；后续展示优化暂缓** | 样例验证现有统一查询的分组统计在同一权限/筛选下与清单计数/ID 一致；差异均可由零计数分组桶与 per-group 分页解释，未授权数据不计入。当前不需要另建统计服务或数据模型 | 若收到“图表/仪表盘”类反馈，再单独立项评估展示层聚合与性能；需真实查询规模、指标定义与权限审计需求，不虚构使用频率 |
| 轻量自动化循环保护 | R03、R04 扩展 | **暂缓** | 样例证明用事件/效果幂等键、循环检测、跳数/效果上限与 noop 抑制可使互触发规则终止且重复投递无重复副作用；但自动化会改变写入语义与责任边界，样例不等同产品级规则设计、权限与审计留存方案 | 需真实场景反馈确认规则需求与可接受自动化边界；推进前必须单独设计规则 DSL/触发范围、幂等键持久化、审计留存/导出、失败补偿与权限模型，并另立提案 |

## 未上线候选功能确认

- 服务端未新增模板、迭代、自动化或统计专用实体/迁移/路由；本工作包未改生产代码（仅 P4B/P4C 各自功能变更）。
- 前端未新增模板/迭代/自动化入口；分组统计继续来自既有统一查询接口。
- `tests/P4D` 仅是隔离可执行样例，不随应用镜像部署，不构成产品承诺；所有结论等待真实用户反馈与后续独立提案。
