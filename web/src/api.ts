export type Choice = { id: string; fieldId: string; name: string; position: number; color: string | null }
export type Field = {
  id: string; projectId: string; key: string; name: string; type: string; position: number
  disabled: boolean; defaultValue: unknown; choices: Choice[]
}
export type Project = { id: string; name: string; description: string; archivedAt: string | null; fields: Field[] }
export type TrashedItem = { id: string; number: number; title: string; isArchived: boolean; version: number; trashedAt: string }
export type FieldValue = { fieldId: string; choiceId: string | null; value: unknown }
export type Item = {
  id: string; projectId: string; number: number; rank: string; parentId?: string | null; title: string; body: string
  createdAt: string; isArchived: boolean; version: number; values: FieldValue[]
}
export type User = { id: string; username: string; displayName: string }
export type AuthStatus = { initialized: boolean; user: User | null; isAdmin: boolean }
export type AdminGroup = { id: string; name: string }
export type AdminCapabilities = { isAdmin: boolean; groups: AdminGroup[]; account: User }
export type Member = { userId: string; username: string; displayName: string; role: "Owner" | "Editor" | "Viewer" }
export type Comment = {
  id: string; workItemId: string; authorId: string; authorUsername: string
  authorDisplayName: string; body: string; createdAt: string
}
export type Activity = {
  id: string; workItemId: string; actorId: string; actorUsername: string; actorDisplayName: string
  type: string; field: string | null; fieldId: string | null
  oldValue: unknown; newValue: unknown; summary: string | null; createdAt: string
}
export type FilterNode = {
  op: string
  fieldId?: string
  value?: unknown
  children?: FilterNode[]
}
export type ColumnConfig = { fieldId: string; width: number; visible: boolean }
export type ViewConfig = {
  schemaVersion: number
  layout: "table" | "board" | "timeline"
  search?: string
  archived?: boolean
  filter?: FilterNode | null
  sortBy?: string | null
  descending?: boolean
  groupBy?: string | null
  startFieldId?: string | null
  endFieldId?: string | null
  columns?: ColumnConfig[]
  cardFields?: string[]
}
export type ViewIssue = { path: string; code: string; fieldId: string | null; fieldType: string | null }
export type SavedView = { id: string; projectId: string; name: string; config: ViewConfig; issues: ViewIssue[] }
export type ToolToken = {
  id: string; name: string; prefix: string; createdAt: string; revokedAt: string | null
}
export type IssuedToolToken = ToolToken & { token: string }
export type ItemQuery = {
  search?: string
  archived?: boolean
  filter?: FilterNode | null
  sortBy?: string | null
  descending?: boolean
  groupBy?: string | null
  limit?: number
  cursor?: string | null
}
export type QueryGroup = { choiceId: string | null; total: number; items: Item[]; next: string | null }
export type QueryResult = { groups: QueryGroup[] }
export type IssueLabelMapping = { label: string; fieldId: string; choiceId: string }
export type GitHubMapping = { title: boolean; body: boolean; labels: IssueLabelMapping[] }
export type Integration = {
  projectId: string; source: string; secret: string; webhookPath: string; mapping: unknown
  enabled: boolean; createdAt: string; updatedAt: string
}
export type WebhookEndpoint = {
  id: string; projectId: string; name: string; url: string; secret: string
  enabled: boolean; createdAt: string; updatedAt: string
}
export type WebhookAttempt = {
  attempt: number; statusCode: number | null; success: boolean; error: string | null
  responseBody: string | null; attemptedAt: string
}
export type WebhookDelivery = {
  id: string; projectId: string; endpointId: string; endpointName: string; eventId: string
  eventType: string; status: "pending" | "retrying" | "delivered" | "failed" | string
  attemptCount: number; maxAttempts: number; nextAttemptAt: string
  lastStatusCode: number | null; lastError: string | null; lastResponse: string | null
  createdAt: string; updatedAt: string; completedAt: string | null; attemptHistory: WebhookAttempt[]
}
export type ExternalEvent = {
  id: string; projectId: string; source: string; externalEventId: string; type: string
  outcome: string; sourceChain: string[]; payload: unknown; receivedAt: string
}
export type ExternalRun = {
  id: string; projectId: string; workItemId: string; workItemTitle: string; source: string
  externalRunId: string; status: string; summary: string | null; result: unknown
  reference: string | null; receivedAt: string
}

export class ApiError extends Error {
  code: string
  status: number
  path: string | null
  current: unknown
  constructor(status: number, code: string, path: string | null, current: unknown = null) {
    super(code)
    this.name = "ApiError"
    this.status = status
    this.code = code
    this.path = path
    this.current = current
  }
}

const errorText: Record<string, string> = {
  version_conflict: "工作项已被其他操作更新，请重新读取后再试。",
  version_required: "缺少版本信息，请重新打开工作项后再试。",
  project_archived: "项目已归档，不能执行此操作。",
  item_archived: "工作项已归档，不能编辑。",
  item_trashed: "工作项已移到回收站。",
  item_not_trashed: "工作项已离开回收站，请刷新列表。",
  item_has_hierarchy: "工作项存在父子关系，可使用归档。",
  item_has_comments: "工作项已有评论，可使用归档。",
  item_has_external_links: "工作项已关联外部记录，可使用归档。",
  field_disabled: "该字段已停用，不能再写入。",
  status_required: "状态为必填字段，不能清除。",
  invalid_option: "选项已失效或不属于当前字段，请刷新后重试。",
  invalid_value: "值不符合字段类型，请修正后重试。",
  invalid_name: "名称不能为空且不能超过 200 个字符。",
  duplicate_view: "已存在同名视图，请换一个名称。",
  last_view: "这是最后一个视图，不能删除。",
  view_not_found: "视图不存在，或不属于当前项目。",
  project_not_found: "项目不存在。",
  field_not_found: "字段不存在。",
  item_not_found: "工作项不存在。",
  stale_neighbors: "看板顺序已变化，请刷新后重试。",
  duplicate_key: "字段键已存在。",
  duplicate_choice: "选项名称已存在。",
  invalid_choices: "选项数量必须在 1–100 之间。",
  invalid_replacement: "请选择同一字段内的其他选项作为替代。",
  replacement_required: "该选项仍在使用或作为默认值，需要先指定替代选项。",
  invalid_config: "视图配置格式无效。",
  invalid_field: "字段不存在或不属于当前项目。",
  invalid_sort: "该字段不支持排序。",
  invalid_group: "该字段不支持分组。",
  invalid_group_field: "看板只能按单选字段分列。",
  invalid_filter: "筛选条件无效。",
  invalid_children: "条件组必须包含 1–32 个条件。",
  invalid_operator: "该字段不支持此操作符。",
  invalid_limit: "分页大小必须在 1–100 之间。",
  invalid_cursor: "分页位置已失效，请重新查询。",
  invalid_type: "字段类型无效。",
  members_pending: "成员字段将在权限功能完成后开放。",
  unknown_tool: "工具不存在。",
  invalid_input: "输入格式无效。",
  invalid_query: "查询参数无效。",
  empty_selection: "多选条件至少需要一个选项。",
  invalid_date_mapping: "时间轴需要选择开始和结束日期字段。",
  invalid_date_field: "时间轴字段必须是日期类型。",
  invalid_mapping: "外部事件映射无效，请检查字段与选项。",
  invalid_source: "外部事件来源名称无效。",
  invalid_url: "投递地址必须是有效的 HTTP(S) 链接。",
  invalid_secret: "签名密钥不能为空且不能超过 200 个字符。",
  integration_not_found: "外部事件集成不存在。",
  integration_disabled: "该外部事件来源已停用。",
  endpoint_not_found: "投递端点不存在。",
  invalid_signature: "Webhook 签名验证失败。",
  invalid_timestamp: "Webhook 时间戳已过期或无效。",
  self_loop: "检测到自身回送事件，已拒绝处理。",
  invalid_payload: "Webhook 负载格式无效。",
  payload_too_large: "Webhook 负载过大。",
  delivery_not_found: "投递记录不存在。",
  delivery_not_failed: "只有最终失败的投递可以重试。",
  rank_exhausted: "无法计算排序位置，请重试。",
  unauthorized: "请先登录。",
  forbidden: "当前角色无权执行此操作。",
  invalid_origin: "请求来源无效。",
  invalid_credentials: "用户名或密码错误。",
  already_initialized: "系统已完成初始化，请直接登录。",
  invalid_username: "用户名不能为空且不能超过 100 个字符。",
  invalid_password: "密码不能为空。",
  duplicate_username: "用户名已存在。",
  user_not_found: "用户不存在。",
  member_exists: "该用户已经是项目成员。",
  member_not_found: "成员不存在。",
  invalid_role: "角色无效。",
  last_owner: "至少需要保留一位项目所有者。",
  invalid_member: "只能选择当前项目成员。",
  invalid_parent: "父工作项必须是同一项目中的其他工作项。",
  parent_cycle: "父子关系不能形成循环。",
  invalid_comment: "评论内容不能为空且不能超过 10000 个字符。",
  token_not_allowed: "工具令牌不能用于浏览器接口，请使用登录会话。",
  token_not_found: "工具令牌不存在或不属于当前账户。",
  network_error: "网络连接失败，请检查连接后重试。",
  request_failed: "请求失败，请稍后重试。"
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return errorText[error.code] ?? `请求失败：${error.code}`
  if (error instanceof DOMException && error.name === "AbortError") return ""
  return error instanceof Error ? error.message : "操作失败，请重试。"
}

function base(projectId?: string) {
  return "/api/v1/projects" + (projectId ? `/${projectId}` : "")
}

async function request<T>(path: string, init?: RequestInit & { version?: number }): Promise<T> {
  const headers = new Headers(init?.headers)
  if (init?.body !== undefined) headers.set("Content-Type", "application/json")
  if (init?.version !== undefined) headers.set("If-Match", `"${init.version}"`)
  let response: Response
  try {
    response = await fetch(path, { ...init, headers })
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e
    throw new ApiError(0, "network_error", null)
  }
  if (!response.ok) {
    let code = "request_failed"
    let errorPath: string | null = null
    let current: unknown = null
    try {
      const body = await response.json()
      code = body.code ?? code
      errorPath = body.path ?? null
      current = body.current ?? null
    } catch { /* non-JSON error */ }
    if (response.status === 401 && !path.startsWith("/api/v1/auth/"))
      window.dispatchEvent(new CustomEvent("mingo-auth-expired"))
    throw new ApiError(response.status, code, errorPath, current)
  }
  if (response.status === 204) return undefined as T
  return await response.json() as T
}

function send<T>(method: string, path: string, body?: unknown, extra?: { version?: number; signal?: AbortSignal }) {
  return request<T>(path, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    version: extra?.version,
    signal: extra?.signal
  })
}

export const api = {
  authStatus: () => request<AuthStatus>("/api/v1/auth/status"),
  setup: (input: { username: string; displayName: string; password: string }) =>
    send<User>("POST", "/api/v1/auth/setup", input),
  login: (input: { username: string; password: string }) => send<User>("POST", "/api/v1/auth/login", input),
  logout: () => send<void>("POST", "/api/v1/auth/logout"),
  listUsers: (search = "") => request<User[]>(`/api/v1/users?search=${encodeURIComponent(search)}`),
  createUser: (input: { username: string; displayName: string; password: string }) =>
    send<User>("POST", "/api/v1/users", input),
  adminCapabilities: () => request<AdminCapabilities>("/api/v1/admin/capabilities"),

  listTokens: () => request<ToolToken[]>("/api/v1/tokens"),
  createToken: (name?: string) => send<IssuedToolToken>("POST", "/api/v1/tokens", { name }),
  revokeToken: (tokenId: string) => send<ToolToken>("DELETE", `/api/v1/tokens/${tokenId}`),

  listProjects: (archived = false) => request<Project[]>(base() + `?archived=${archived}`),
  createProject: (input: { name: string; statuses?: string[]; description?: string }) => send<Project>("POST", base(), input),
  getProject: (projectId: string) => request<Project>(base(projectId)),
  updateProject: (projectId: string, patch: { name?: string; description?: string }) =>
    send<Project>("PATCH", base(projectId), patch),
  archiveProject: (projectId: string, archive: boolean) =>
    send<Project>("POST", base(projectId) + (archive ? "/archive" : "/restore")),

  listMembers: (projectId: string) => request<Member[]>(base(projectId) + "/members"),
  addMember: (projectId: string, input: { username: string; role: string }) =>
    send<Member>("POST", base(projectId) + "/members", input),
  updateMember: (projectId: string, userId: string, role: string) =>
    send<Member>("PATCH", base(projectId) + `/members/${userId}`, { role }),
  deleteMember: (projectId: string, userId: string) =>
    send<void>("DELETE", base(projectId) + `/members/${userId}`),

  listViews: (projectId: string) => request<SavedView[]>(base(projectId) + "/views"),
  getView: (projectId: string, viewId: string) => request<SavedView>(base(projectId) + `/views/${viewId}`),
  createView: (projectId: string, input: { name: string; config?: ViewConfig }) =>
    send<SavedView>("POST", base(projectId) + "/views", input),
  updateView: (projectId: string, viewId: string, patch: { name?: string; config?: ViewConfig }) =>
    send<SavedView>("PATCH", base(projectId) + `/views/${viewId}`, patch),
  copyView: (projectId: string, viewId: string, input: { name?: string }) =>
    send<SavedView>("POST", base(projectId) + `/views/${viewId}/copy`, input),
  deleteView: (projectId: string, viewId: string) => send<void>("DELETE", base(projectId) + `/views/${viewId}`),

  queryItems: (projectId: string, query: ItemQuery, signal?: AbortSignal) =>
    send<QueryResult>("POST", base(projectId) + "/items/query", query, { signal }),
  createItem: (projectId: string, input: { title: string; body?: string; values?: Record<string, unknown | null> }) =>
    send<Item>("POST", base(projectId) + "/items", input),
  getItem: (projectId: string, itemId: string) => request<Item>(base(projectId) + `/items/${itemId}`),
  updateItem: (projectId: string, itemId: string, patch: { title?: string; body?: string; parentId?: string | null }, version: number) =>
    send<Item>("PATCH", base(projectId) + `/items/${itemId}`, patch, { version }),
  archiveItem: (projectId: string, itemId: string, archive: boolean, version: number) =>
    send<Item>("POST", base(projectId) + `/items/${itemId}/${archive ? "archive" : "restore"}`, {}, { version }),
  checkTrashEligibility: (projectId: string, itemId: string) =>
    request<void>(base(projectId) + `/items/${itemId}/trash-eligibility`),
  trashItem: (projectId: string, itemId: string, version: number) =>
    send<Item>("POST", base(projectId) + `/items/${itemId}/trash`, {}, { version }),
  listTrash: (projectId: string) => request<TrashedItem[]>(base(projectId) + "/trash"),
  restoreTrashedItem: (projectId: string, itemId: string, version: number) =>
    send<Item>("POST", base(projectId) + `/trash/${itemId}/restore`, {}, { version }),
  setFieldValue: (projectId: string, itemId: string, fieldId: string, value: unknown, version: number) =>
    value === undefined
      ? send<Item>("DELETE", base(projectId) + `/items/${itemId}/fields/${fieldId}`, undefined, { version })
      : send<Item>("PUT", base(projectId) + `/items/${itemId}/fields/${fieldId}`, { value }, { version }),
  moveItem: (
    projectId: string, itemId: string, input: { fieldId: string; choiceId: string | null; afterId?: string | null; beforeId?: string | null },
    version: number
  ) => send<Item>("POST", base(projectId) + `/items/${itemId}/move`, input, { version }),

  addField: (projectId: string, input: { key: string; name: string; type: string; choices?: string[] | null; defaultValue?: unknown }) =>
    send<Field>("POST", base(projectId) + "/fields/", input),
  updateField: (projectId: string, fieldId: string, patch: { name?: string; position?: number; disabled?: boolean; defaultValue?: unknown }) =>
    send<Field>("PATCH", base(projectId) + `/fields/${fieldId}`, patch),
  addChoice: (projectId: string, fieldId: string, input: { name: string; color?: string | null }) =>
    send<Field>("POST", base(projectId) + `/fields/${fieldId}/choices`, input),
  updateChoice: (projectId: string, fieldId: string, choiceId: string, patch: { name?: string; position?: number; color?: string | null }) =>
    send<Field>("PATCH", base(projectId) + `/fields/${fieldId}/choices/${choiceId}`, patch),
  choiceImpact: (projectId: string, fieldId: string, choiceId: string) =>
    request<{ count: number; isDefault: boolean }>(base(projectId) + `/fields/${fieldId}/choices/${choiceId}/impact`),
  deleteChoice: (projectId: string, fieldId: string, choiceId: string, replacement?: string) =>
    send<Field>("DELETE", base(projectId) + `/fields/${fieldId}/choices/${choiceId}` + (replacement ? `?replacement=${replacement}` : "")),

  listComments: (projectId: string, itemId: string) =>
    request<Comment[]>(base(projectId) + `/items/${itemId}/comments`),
  addComment: (projectId: string, itemId: string, body: string) =>
    send<Comment>("POST", base(projectId) + `/items/${itemId}/comments`, { body }),
  listActivities: (projectId: string, itemId: string) =>
    request<Activity[]>(base(projectId) + `/items/${itemId}/activity`),

  listIntegrations: (projectId: string) => request<Integration[]>(base(projectId) + "/integrations"),
  getIntegration: (projectId: string, source: string) =>
    request<Integration>(base(projectId) + `/integrations/${encodeURIComponent(source)}`),
  saveIntegration: (projectId: string, source: string, input: { secret?: string; mapping?: unknown; enabled?: boolean }) =>
    send<Integration>("PUT", base(projectId) + `/integrations/${encodeURIComponent(source)}`, input),
  deleteIntegration: (projectId: string, source: string) =>
    send<void>("DELETE", base(projectId) + `/integrations/${encodeURIComponent(source)}`),
  listWebhookEndpoints: (projectId: string) =>
    request<WebhookEndpoint[]>(base(projectId) + "/webhook-endpoints"),
  createWebhookEndpoint: (projectId: string, input: { name: string; url: string; secret?: string }) =>
    send<WebhookEndpoint>("POST", base(projectId) + "/webhook-endpoints", input),
  updateWebhookEndpoint: (projectId: string, endpointId: string,
    patch: { name?: string; url?: string; secret?: string; enabled?: boolean }) =>
    send<WebhookEndpoint>("PATCH", base(projectId) + `/webhook-endpoints/${endpointId}`, patch),
  deleteWebhookEndpoint: (projectId: string, endpointId: string) =>
    send<void>("DELETE", base(projectId) + `/webhook-endpoints/${endpointId}`),
  listWebhookDeliveries: (projectId: string) =>
    request<WebhookDelivery[]>(base(projectId) + "/webhook-deliveries"),
  retryWebhookDelivery: (projectId: string, deliveryId: string) =>
    send<WebhookDelivery>("POST", base(projectId) + `/webhook-deliveries/${deliveryId}/retry`),
  listExternalEvents: (projectId: string) =>
    request<ExternalEvent[]>(base(projectId) + "/external-events"),
  listProjectRuns: (projectId: string) =>
    request<ExternalRun[]>(base(projectId) + "/runs"),
  listItemRuns: (projectId: string, itemId: string) =>
    request<ExternalRun[]>(base(projectId) + `/items/${itemId}/runs`)
}
