# 外部事件使用说明

面向 [4B 外部事件](../../openspec/changes/archive/2026-12-22-p4b-external-events/proposal.md)，覆盖需求 R12 扩展。外部事件只负责签名事件收发、GitHub Issues 显式映射和外部运行引用记录，不包含内置任务执行器，也不会因外部运行失败/成功自动修改工作项状态或自动关闭工作项。

## 能力边界

- 入站 Webhook：按项目与来源配置密钥，校验时间窗、HMAC 签名、事件 ID 去重和来源链，拒绝自身回送（回环）。错误签名、过期时间戳、自回环均在写入前拒绝，不产生任何业务副作用。
- GitHub Issues 映射：只处理显式配置的映射（标题、正文、标签到单选/多选选项）；同一外部对象 ID 只关联一条工作项，只更新已映射字段；无映射的 Issue 更新忽略。
- 外部运行：按来源 + 运行 ID 幂等追加到工作项的外部运行记录，可同时查看失败与成功运行引用、摘要和结果，不修改状态、字段或版本。
- 出站投递：业务写入事务内为已启用的投递端点保存待投递事件，后台按指数退避限次重试，记录每次尝试与最终结果（状态、HTTP 状态码、错误、响应摘要）。

## 权限

- 项目 Owner：查看/配置/删除入站来源（含映射与密钥）、管理出站投递端点、手动重试失败的投递。
- 项目 Viewer / Editor / Owner：读取投递记录、入站事件、项目外部运行和工作项外部运行；详情抽屉展示外部运行。
- 非项目成员与不存在的项目一致返回 `project_not_found`（404）。外部 Webhook 入口只使用签名验证，不使用浏览器 Cookie。

## 管理接口

以下接口需要浏览器登录会话；配置类接口需项目 Owner：

| 方法与路径 | 说明 |
| --- | --- |
| `GET /api/v1/projects/{projectId}/integrations` | 列出入站来源配置（含密钥、映射、Webhook 路径） |
| `GET /api/v1/projects/{projectId}/integrations/{source}` | 读取单个来源配置 |
| `PUT /api/v1/projects/{projectId}/integrations/{source}` | 新建或更新来源；请求 `{ "secret": "...", "enabled": true, "mapping": { ... } }`，`secret` 留空则生成或保留原密钥 |
| `DELETE /api/v1/projects/{projectId}/integrations/{source}` | 删除来源配置 |
| `GET /api/v1/projects/{projectId}/webhook-endpoints` | 列出出站投递端点（含密钥） |
| `POST /api/v1/projects/{projectId}/webhook-endpoints` | 新建端点 `{ "name", "url", "secret?" }`；省略密钥时生成 `whsec_*` |
| `PATCH /api/v1/projects/{projectId}/webhook-endpoints/{id}` | 修改 `name` / `url` / `secret` / `enabled` |
| `DELETE /api/v1/projects/{projectId}/webhook-endpoints/{id}` | 删除端点及其投递记录 |
| `GET /api/v1/projects/{projectId}/webhook-deliveries` | 最近 100 条投递记录及尝试历史 |
| `POST /api/v1/projects/{projectId}/webhook-deliveries/{id}/retry` | 仅最终 `failed` 的投递可重新排队 |
| `GET /api/v1/projects/{projectId}/external-events` | 入站事件及结果、来源链 |
| `GET /api/v1/projects/{projectId}/runs` | 项目外部运行列表 |
| `GET /api/v1/projects/{projectId}/items/{itemId}/runs` | 单个工作项的外部运行列表 |

### GitHub 映射格式

`source` 为 `github` 时，`mapping` 必须是显式配置：

```json
{
  "title": true,
  "body": false,
  "labels": [
    { "label": "urgent", "fieldId": "<字段 ID>", "choiceId": "<选项 ID>" }
  ]
}
```

- `title` / `body` 控制是否更新系统标题/正文。
- `labels` 每一项把 GitHub 标签名映射到同一项目中未停用的 `SingleSelect` 或 `MultiSelect` 字段选项；保存时校验字段、选项归属和标签唯一性，非法配置返回 400 `invalid_mapping`。
- 单选字段：出现映射标签时设置对应选项；标签移除时仅清除当前值为该映射选项的字段（`status` 不会清除）；多选字段只按映射标签增删映射选项，保留未映射选项。
- Issue 创建：按 `issue.id`（缺失时用 `repository#number`）作为外部对象 ID；标题按映射设置（未映射时使用 `Issue #<number>`），正文按 `body` 映射决定是否写入；同时应用显式标签映射与项目字段默认值。重复事件 ID 或已映射对象不会再次创建工作项。
- 其他来源（如 `execution`）可保存任意对象 `mapping` 或省略。

## 入站 Webhook 契约

```text
POST /api/v1/webhooks/{projectId}/{source}
Content-Type: application/json
X-Mingo-Timestamp: <Unix 秒>
X-Mingo-Signature: sha256=<HMAC-SHA256(secret, "{timestamp}.{rawBody}") 十六进制小写>
```

- 时间戳必须有效且与服务端时钟相差不超过 `ExternalEvents:TimestampWindowSeconds`（默认 300 秒），否则 401 `invalid_timestamp`。
- 也可使用 GitHub 标准头 `X-Hub-Signature-256: sha256=<HMAC-SHA256(secret, rawBody)>`；此时仍必须携带 `X-Mingo-Timestamp` 并在时间窗内。签名不匹配返回 401 `invalid_signature`。
- 事件 ID 取正文 `eventId`，或回退 `X-Mingo-Delivery` / `X-GitHub-Delivery`；同一 `(项目, 来源, 事件 ID)` 只处理一次，重放返回 200 `{ "status": "duplicate" }` 且无副作用。
- 来源链由正文 `chain`、`origin` 以及 `X-Mingo-Chain`、`X-Mingo-Origin` 合并去重后保存；若包含本实例 ID（`ExternalEvents:InstanceId`，默认 `mingo-projects`），返回 400 `self_loop` 并拒绝。本实例出站事件正文含 `origin` 与 `chain`，因此被回送到自身时会被拒绝。
- 处理成功会返回 200 确认对象（`status` 为 `created` / `updated` / `changed` / `unchanged` / `recorded` / `ignored` / `duplicate` 等，附带 `eventId`、`type` 及适用时的 `workItemId` / `runId`）。

### Issue 事件示例

```json
{
  "eventId": "evt-create-1",
  "type": "issue.created",
  "origin": "github",
  "chain": ["github"],
  "payload": {
    "repository": { "full_name": "acme/tasks" },
    "issue": {
      "id": 9001,
      "number": 42,
      "title": "Issue One",
      "body": "raw body",
      "labels": [{ "name": "urgent" }]
    }
  }
}
```

- 更新事件使用 `type: "issue.updated"`（也接受 GitHub 风格 `X-GitHub-Event: issues` 配合正文 `action: "edited"` / `"opened"`，以及 `issue.updated` / `issue.edited` 别名）。
- 同一事件 ID 再次投递属于投递重放，按 `duplicate` 忽略；新事件 ID 更新已映射 Issue 时仅更新已映射字段，只有实际变化才递增工作项 `version`。
- 未映射 Issue 的更新返回 `status: ignored`，原因 `issue_not_mapped`；已归档工作项不更新（原因 `item_archived`）。

### 外部运行事件示例

```json
{
  "eventId": "run-event-1",
  "type": "run.completed",
  "payload": {
    "workItemId": "<工作项 ID>",
    "runId": "run-101",
    "status": "failed",
    "summary": "unit tests failed",
    "result": { "exitCode": 1, "stage": "unit" },
    "reference": "https://ci.example/runs/101"
  }
}
```

- 按 `(项目, 来源, runId)` 幂等保存；同一工作项可关联多次失败/成功运行。
- 运行记录只读展示引用（`reference`）、摘要和 `result` 原始 JSON；不会修改工作项的状态、字段或版本。

## 出站投递

- 启用的投递端点会在任何项目写入事务提交前，与业务变更同事务写入 `WebhookDeliveries`（`item.changed` / `project.changed`），保证写入失败不会留下待投递记录。
- 后台服务 `WebhookDeliveryWorker` 对 `pending` / `retrying` 记录投递：
  - 请求头：`X-Mingo-Event-Id`、`X-Mingo-Event-Type`、`X-Mingo-Delivery-Id`、`X-Mingo-Origin`、`X-Mingo-Timestamp`、`X-Mingo-Signature`（与入站相同的 `timestamp.body` 签名算法）。
  - 请求体包含 `eventId`、`type`、`projectId`、`occurredAt`、`origin`、`chain`、`data`，不包含签名密钥。
  - 2xx 记为 `delivered`；网络错误或非 2xx 按 `RetryBaseDelayMs * 2^(attempt-1)` 指数退避重试，达到 `MaxAttempts` 后记为 `failed` 并记录最终 HTTP 状态/错误/响应摘要。
  - 每次尝试写入 `WebhookDeliveryAttempts`（尝试序号、状态码、成功标记、错误、响应摘要、时间）。
  - 端点被停用或删除时，对应待投递记录按失败记录处理（删除端点会级联删除其投递与尝试历史）。
- 运行时配置项（可经环境变量如 `ExternalEvents__RetryBaseDelayMs=250` 覆盖）：
  - `ExternalEvents:InstanceId`（默认 `mingo-projects`）
  - `ExternalEvents:TimestampWindowSeconds`（默认 300）
  - `ExternalEvents:PollIntervalMs`（默认 500）
  - `ExternalEvents:RetryBaseDelayMs`（默认 500）
  - `ExternalEvents:MaxAttempts`（默认 5）
  - `ExternalEvents:DeliveryTimeoutMs`（默认 5000）

## 界面入口

- 项目设置 → **外部事件**（`/projects/{projectId}/settings/integrations`）：Owner 可配置入站来源、GitHub 标签映射、出站端点，启用/停用或删除端点，查看入站事件、投递记录与尝试历史、手动重试失败投递、查看项目外部运行。Viewer/Editor 可查看列表但不能修改集成。
- 工作项详情抽屉 → **外部运行**：显示该工作项的全部外部运行、运行标识、引用链接、状态、摘要与结果 JSON；只读，不影响属性编辑。

## 迁移、备份与恢复

增量迁移 `20261222084449_P4ExternalEvents` 新增表：`ExternalIntegrations`、`ExternalEvents`、`IssueMappings`、`ExternalRuns`、`WebhookEndpoints`、`WebhookDeliveries`、`WebhookDeliveryAttempts`（含项目/工作项外键、去重唯一索引与查询索引）。不修改既有项目、字段、工作项、评论、活动、视图、成员和令牌表。

按 [自托管发布使用说明](self-hosting.md) 的流程：先备份 SQLite → 停止写入 → `--migrate` → 启动并检查 `/health`；失败时停止写入并恢复备份与匹配的应用版本。外部表数据随 SQLite 备份/恢复一并保留。

## 安全边界

- Webhook 入口不使用 Cookie 会话，只验证签名、时间窗、去重与来源链；请通过 HTTPS 反向代理暴露该入口并保护来源密钥。
- 集成密钥与端点密钥保存在当前 SQLite 数据库中，以便服务端计算/验证 HMAC；数据库备份需按敏感数据保护。
- 外部事件不执行外部任务、不自动变更业务状态、不实现 Issue 平台同步双向写回的全部语义；GitHub 映射只支持显式配置的字段。
