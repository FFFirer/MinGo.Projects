export type Choice = { id: string; fieldId: string; name: string; position: number; color: string | null }
export type Field = {
  id: string; projectId: string; key: string; name: string; type: string; position: number
  disabled: boolean; defaultValue: unknown; choices: Choice[]
}
export type Project = { id: string; name: string; description: string; archivedAt: string | null; fields: Field[] }
export type FieldValue = { fieldId: string; choiceId: string | null; value: unknown }
export type Item = {
  id: string; projectId: string; number: number; rank: string; title: string; body: string
  createdAt: string; isArchived: boolean; version: number; values: FieldValue[]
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
  layout: "table" | "board"
  search?: string
  archived?: boolean
  filter?: FilterNode | null
  sortBy?: string | null
  descending?: boolean
  groupBy?: string | null
  columns?: ColumnConfig[]
  cardFields?: string[]
}
export type ViewIssue = { path: string; code: string; fieldId: string | null; fieldType: string | null }
export type SavedView = { id: string; projectId: string; name: string; config: ViewConfig; issues: ViewIssue[] }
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

export class ApiError extends Error {
  code: string
  status: number
  path: string | null
  constructor(status: number, code: string, path: string | null) {
    super(code)
    this.name = "ApiError"
    this.status = status
    this.code = code
    this.path = path
  }
}

const errorText: Record<string, string> = {
  version_conflict: "工作项已被其他操作更新，请重新读取后再试。",
  version_required: "缺少版本信息，请重新打开工作项后再试。",
  project_archived: "项目已归档，不能执行此操作。",
  item_archived: "工作项已归档，不能编辑。",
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
  rank_exhausted: "无法计算排序位置，请重试。"
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return errorText[error.code] ?? `请求失败：${error.code}`
  if (error instanceof DOMException && error.name === "AbortError") return ""
  return error instanceof Error ? error.message : "操作失败，请重试。"
}

function base(projectId?: string) {
  return "/api/projects" + (projectId ? `/${projectId}` : "")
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
    try {
      const body = await response.json()
      code = body.error ?? body.code ?? code
      errorPath = body.path ?? null
    } catch { /* non-JSON error */ }
    throw new ApiError(response.status, code, errorPath)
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
  listProjects: (archived = false) => request<Project[]>(base() + `?archived=${archived}`),
  createProject: (input: { name: string; statuses?: string[]; description?: string }) => send<Project>("POST", base(), input),
  getProject: (projectId: string) => request<Project>(base(projectId)),
  updateProject: (projectId: string, patch: { name?: string; description?: string }) =>
    send<Project>("PATCH", base(projectId), patch),
  archiveProject: (projectId: string, archive: boolean) =>
    send<Project>("POST", base(projectId) + (archive ? "/archive" : "/restore")),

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
  createItem: (projectId: string, input: { title: string; body?: string }) =>
    send<Item>("POST", base(projectId) + "/items", input),
  getItem: (projectId: string, itemId: string) => request<Item>(base(projectId) + `/items/${itemId}`),
  updateItem: (projectId: string, itemId: string, patch: { title?: string; body?: string }, version: number) =>
    send<Item>("PATCH", base(projectId) + `/items/${itemId}`, patch, { version }),
  archiveItem: (projectId: string, itemId: string, archive: boolean, version: number) =>
    send<Item>("POST", base(projectId) + `/items/${itemId}/${archive ? "archive" : "restore"}`, {}, { version }),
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
    send<Field>("DELETE", base(projectId) + `/fields/${fieldId}/choices/${choiceId}` + (replacement ? `?replacement=${replacement}` : ""))
}
