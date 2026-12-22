# P4B 外部事件验证与需求覆盖记录

记录日期：2026-12-22。范围：路线图 P4 工作包 4B（外部事件），对应需求 R12 扩展：签名验证、出站投递重试与失败记录、GitHub Issues 显式映射与幂等写入、关联多次外部运行，且不自动修改工作项业务状态。

不包含内置任务执行器、自动关闭工作项、Agent 运行时或通用 Issue 平台双向同步；不引入候选扩展功能。

## 需求覆盖

| 规格要求 / 场景 | 实现 | 验证入口 |
| --- | --- | --- |
| 签名验证、投递重试和失败记录：入站错误签名无业务副作用 | 入站入口 `/api/webhooks/{projectId}/{source}` 不走 Cookie 会话；`HandleExternalWebhook` 在事务前校验 `(项目, 来源, 事件 ID)` 集成启用状态、`X-Mingo-Timestamp` 时间窗（默认 ±300 秒）、`X-Mingo-Signature = sha256=HMAC(secret, "{timestamp}.{rawBody}")`（兼容 GitHub `X-Hub-Signature-256` 对原始正文签名但同样要求时间戳）；失败分别返回 401 `invalid_signature` / `invalid_timestamp`，不写入事件/工作项/映射/运行 | `tests/P4B` 第 2、3 组：错误签名、过期时间戳、来源链自回环均 400/401，数据库无新事件、工作项、映射或运行 |
| 回环与重放防护 | 出站事件正文包含本实例 `origin` 与 `chain`；处理入站时合并正文与 `X-Mingo-Origin` / `X-Mingo-Chain` 来源链，命中本实例 `ExternalEvents:InstanceId` 返回 400 `self_loop`；相同事件 ID 重复投递返回 200 `duplicate` 且不再执行业务；事件结果保存来源链与结果 | `tests/P4B`：自回环拒绝且零副作用；事件重放 `duplicate` 不重复更新/建项；恢复后事件含 `sourceChain` 与 outcome |
| 出站事务内保存与后台退避重试 | `Workspace.Write` 在提交前调用 `QueueProjectEvent`，与业务变更同一 SQLite 事务写入 `WebhookDeliveries`（`item.changed` / `project.changed`）；`WebhookDeliveryWorker` 按 `PollIntervalMs` 领取到期记录，签名发送 `X-Mingo-Event-Id` / `X-Mingo-Event-Type` / `X-Mingo-Delivery-Id` / `X-Mingo-Origin` / `X-Mingo-Timestamp` / `X-Mingo-Signature`；2xx 记 `delivered`，瞬时失败按 `RetryBaseDelayMs * 2^(attempt-1)` 退避重试，达到 `MaxAttempts` 记 `failed`；每次尝试写入 `WebhookDeliveryAttempts`（状态码、错误、响应摘要、时间） | `tests/P4B` 第 5 组：真实临时 HTTP 接收端前两次 503、第三次 200，接收端校验签名/时间戳/来源与事件 ID；断言投递 3 次成功、尝试历史 503/503/200、重试间隔递增；另验证持续 500 的目标 3 次后最终 `failed`、保留状态码/错误，手动重试仅允许 failed（delivered 返回 409），重试后仍受最大尝试次数限制 |
| GitHub Issues 显式映射与幂等写入 | `PUT /api/projects/{projectId}/integrations/github` 校验显式 `mapping`：`title` / `body` 开关与 `labels[{label, fieldId, choiceId}]`（字段必须存在、未停用且为 SingleSelect/MultiSelect，选项属于该字段）；`ExternalIntegrations` 保存来源密钥与映射；`IssueMappings` 以 `(ProjectId, Source, ExternalObjectId)` 唯一关联工作项，`ExternalEvents` 以 `(ProjectId, Source, ExternalEventId)` 去重；创建事件按外部 Issue id 建项并应用标题/正文开关、标签映射与字段默认值，更新事件只更新已映射字段、仅实际变化时递增版本 | `tests/P4B` 第 3、4 组：非法映射（Text 字段作为标签映射）400 `invalid_mapping`；相同创建事件重放 `duplicate` 不重复建项；同对象不同事件 ID `issue_already_mapped` 不建副本；随后更新仅修改标题与映射标签，未映射正文/备注保持不变，版本只加 1；标签移除只清除映射选项；未映射 Issue 更新忽略；GitHub 标准头 + `X-GitHub-Delivery` + `issues` 事件更新成功 |
| 关联多次外部运行，状态保持原值 | `ExternalRuns` 以 `(ProjectId, Source, ExternalRunId)` 唯一；`run.completed` 入站只校验工作项属于当前项目并追加运行记录（`Status`、`Summary`、`ResultJson`、`Reference`、`ReceivedAt`），不调用工作项字段/状态写入；REST `GET .../items/{id}/runs`、`GET .../runs` 返回引用与结果 | `tests/P4B` 第 4 组：同一工作项收到失败 `run-101` 与成功 `run-102` 两次通知，查询可见两条运行标识、参考链接、状态与结果（exitCode 1/0）；重复运行事件被去重；工作项状态字段仍为默认状态、备注不变、版本未变化；Viewer 可读，非成员 404 |
| 界面与完整前端 | 项目设置新增“外部事件”分区（`ExternalEventsSection`）：Owner 配置入站来源/密钥/GitHub 标题正文与标签映射、出站端点与启停/删除、手动重试失败投递；Viewer/Editor 可查看投递记录、尝试历史、入站事件与外部运行；详情抽屉新增“外部运行”只读区，展示运行标识、引用链接、状态、摘要和结果 JSON，不修改属性 | `tests/e2e` `scenarioExternalEvents`：通过 UI 保存 GitHub 来源与标签映射、核对映射持久化、设置页展示事件/运行；详情抽屉显示两条运行引用/状态/结果，状态属性保持默认；回归既有 P5/P2/P3 场景通过；`pnpm --dir web build` 成功 |
| 权限与隔离 | 集成来源、端点管理需项目 Owner；投递/事件/运行读取需项目 Viewer；跨项目或非成员一致 `project_not_found`；Webhook 入口仅接受签名请求 | `tests/P4B`：Editor/Viewer 配置返回 403、Editor 读取集成密钥 403、Editor 管理端点 403、非成员读取运行 404；Viewer 读取投递与运行 200 |
| 迁移、引用完整性与恢复 | 增量迁移 `20261222084449_P4ExternalEvents` 新增 `ExternalIntegrations`、`ExternalEvents`、`IssueMappings`、`ExternalRuns`、`WebhookEndpoints`、`WebhookDeliveries`、`WebhookDeliveryAttempts` 及项目/工作项外键、去重唯一索引、查询索引；不修改既有业务表 | `tests/P4B` 第 1、6 组：上一版本库（`20261221092716_UserEquivalentTokens`）经 `--migrate` 升级保留项目/成员/字段/选项/工作项/评论；空库 `--migrate` 成功；两库 `PRAGMA foreign_key_check` 为空；`--backup` 后追加一条运行再 `--restore` 到隔离目录，`PRAGMA integrity_check=ok`、外键通过、事件/运行/映射/来源/端点/投递/尝试记录完整，恢复启动后仅见备份时点数据（看不到备份后运行）且工作项映射值一致 |
| 使用说明与证据记录 | [外部事件使用说明](../guides/external-events.md) 记录契约、签名算法、映射格式、投递退避、权限、界面入口、迁移与安全边界；本记录覆盖 R12 扩展 | 文档与本记录 |

## 自动化验证结果

在仓库根目录执行：

```powershell
dotnet run --project tests/P4B
```

```text
PASS 2.4 old and empty database migrations preserve data, create event tables and pass foreign key checks
PASS 1.1 failed signature, stale timestamp and self-loop are rejected with no business side effects
PASS 1.2/2.2 GitHub explicit mapping, event replay dedupe, single linked item and mapped-only updates
PASS 1.3/2.3 multiple external runs with references/results recorded and business status unchanged
PASS 1.1/2.1 signed outbound delivery retries transient failures with backoff and records final failures
PASS 2.4 backup/restore preserves external events, runs, mappings, integrations and delivery history
PASS 4B External events verification complete (6 groups)
```

回归与相关检查（2026-12-22 实际执行）：

```powershell
dotnet run --project tests/P1
dotnet run --project tests/P2
dotnet run --project tests/P3
dotnet run --project tests/P4
node tests/e2e/run.mjs
pnpm --dir web build
pwsh ./tests/smoke.ps1
openspec validate --all --strict
openspec validate --changes --strict
```

```text
tests/P1 -> exit 0, PASS 1A–1F
tests/P2 -> exit 0, PASS 2A / 2D
tests/P3 -> exit 0, PASS 3A–3D
tests/P4 -> exit 0, PASS 4A (15 groups)
tests/e2e/run.mjs -> exit 0，含 PASS 4C ... 与 PASS 4B external event settings, explicit mapping and drawer run references/results
pnpm --dir web build -> tsc --noEmit && vite build 成功
./tests/smoke.ps1 -> PASS
openspec validate --all --strict -> 57 passed, 0 failed
openspec validate --changes --strict -> 23 passed, 0 failed
```

## 测试证据要点

- **迁移/恢复**：旧库升级后旧表数据数量保持不变，`External*`/`IssueMappings`/`Webhook*` 表全部存在；`PRAGMA foreign_key_check` 无行。备份后追加 `run-999` 未进入恢复库；恢复库启动后 API 仅返回 `run-101`/`run-102`，说明恢复回退到备份时点。恢复库中的 `ExternalEvents` 为 7 条、`ExternalRuns` 2 条、`IssueMappings` 1 条、`ExternalIntegrations` 2 条、`WebhookEndpoints` 2 条、`WebhookDeliveries` 2 条、`WebhookDeliveryAttempts` 9 条。
- **签名与回环**：错误密钥签名 401 `invalid_signature`；时间戳早 1000 秒 401 `invalid_timestamp`；来源链含 `mingo-p4b-test` 400 `self_loop`；随后数据库事件/工作项/映射/运行计数均为 0，证明校验先于任何写入。
- **GitHub 映射**：创建事件后工作项标题为 `Issue One`、正文为空（`body:false`）、优先级为映射选项、未映射备注为空；重放同一事件 ID 版本不变；更新事件后标题变化、正文仍为空、备注 `keep me` 保留、版本 +1；标签移除只清除映射优先级且备注不变；同 Issue 不同事件 ID 不建第二项；GitHub 标准头 `X-Hub-Signature-256` + `X-GitHub-Delivery` + `issues` 事件更新成功。`IssueMappings` 仅 1 行，`ExternalEvents` 两行。
- **外部运行**：失败与成功运行均保存 references/results；重复运行事件返回 `duplicate`；工作项状态仍为默认状态、版本不变、备注保留；项目运行列表与单项运行列表一致；Viewer 可读，非成员 404。
- **出站投递**：临时接收端校验每个请求签名（`timestamp.body`）与来源 `mingo-p4b-test`、事件 ID 与事件类型 `item.changed`；`transient` 端点 503/503/200 最终 `delivered`，尝试间隔约 80ms/160ms 递增且 `attemptHistory` 三次；`fail` 端点三次 500 最终 `failed`，`LastStatusCode=500`、`LastError` 非空；手动重试仅 failed 可入队并再次达到最大尝试次数；投递 API 展示最终状态与尝试历史。
- **前端**：项目设置“外部事件”分区经 UI 保存 GitHub 来源与标签映射，API 回读 `mapping.title=true`、`body=false`、`labels=[urgent]`；设置页显示入站事件与外部运行；详情抽屉显示失败/成功两条运行、引用链接、摘要与结果 JSON，状态属性保持默认值。

## 已知边界

- 未执行真实 GitHub 平台网络投递或 HTTPS 反向代理；Webhook 签名/映射/GitHub 头兼容性通过隔离临时接收端与真实 API 测试验证。生产部署需由 HTTPS 反向代理暴露入口并保护数据库中的签名密钥。
- 外部运行只保存通知中的引用、摘要与结果 JSON；不执行任务、不自动关闭工作项、不改变状态字段。
- 版本化更新、归档与权限仍复用现有工作项用例；归档工作项的 Issue 更新被记录为 `item_archived` 并忽略。
- 未提交、推送或归档 OpenSpec 变更；测试使用临时 SQLite 数据库与隔离备份目录并在结束后清理。
