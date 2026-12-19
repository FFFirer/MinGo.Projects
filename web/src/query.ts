import type { Field, FilterNode, ItemQuery, Project, ViewConfig, ViewIssue } from "./api"

export const FIELD_TYPES: Record<string, string> = {
  SingleSelect: "单选", MultiSelect: "多选", Text: "文本", Number: "数字",
  Boolean: "布尔", Date: "日期", URL: "链接", User: "成员"
}

export function fieldValue(item: { values: { fieldId: string; value: unknown }[] }, fieldId: string) {
  return item.values.find(v => v.fieldId === fieldId)?.value
}

export function displayFieldValue(
  field: { type: string; choices: { id: string; name: string }[] },
  value: unknown,
  members: { userId: string; username: string; displayName: string }[] = []
): string {
  if (value === undefined || value === null || value === "" ||
    (Array.isArray(value) && value.length === 0)) return "未设置"
  if (field.type === "SingleSelect") return field.choices.find(c => c.id === value)?.name ?? String(value)
  if (field.type === "MultiSelect" && Array.isArray(value))
    return value.map(id => field.choices.find(c => c.id === id)?.name ?? id).join("、")
  if (field.type === "User" && Array.isArray(value))
    return value.map(id => {
      const member = members.find(m => m.userId === id)
      return member?.displayName ?? member?.username ?? String(id)
    }).join("、")
  if (field.type === "Boolean") return value === true ? "是" : "否"
  return String(value)
}

export function normalizeConfig(config: ViewConfig | undefined, project: Project): ViewConfig {
  const layout = config?.layout === "board" ? "board" : "table"
  const status = project.fields.find(f => f.key === "status" && !f.disabled)
  const fields = [...project.fields].sort((a, b) => a.position - b.position)
  const existingColumns = Array.isArray(config?.columns) ? config!.columns! : []
  const columns = existingColumns.length > 0
    ? existingColumns.map(c => ({ fieldId: c.fieldId, width: c.width || 160, visible: c.visible !== false }))
    : fields.filter(f => !f.disabled).map(f => ({ fieldId: f.id, width: f.key === "status" ? 180 : 160, visible: true }))
  const groupBy = layout === "board" ? (config?.groupBy || status?.id || null) : (config?.groupBy ?? null)
  return {
    schemaVersion: 1,
    layout,
    search: config?.search ?? "",
    archived: config?.archived ?? false,
    filter: config?.filter ?? null,
    sortBy: config?.sortBy ?? null,
    descending: config?.descending ?? false,
    groupBy,
    columns,
    cardFields: config?.cardFields ?? (status ? [status.id] : [])
  }
}

export function cloneConfig(config: ViewConfig): ViewConfig {
  return JSON.parse(JSON.stringify(config)) as ViewConfig
}

export function queryFromConfig(config: ViewConfig, layout: "table" | "board", cursor?: string | null): ItemQuery {
  const groupField = layout === "board" ? config.groupBy ?? null : null
  return {
    search: config.search?.trim() ? config.search.trim() : undefined,
    archived: !!config.archived,
    filter: config.filter ?? undefined,
    sortBy: config.sortBy || undefined,
    descending: !!config.descending,
    groupBy: groupField || undefined,
    limit: 50,
    cursor: cursor || undefined
  }
}

export function baseQueryKey(projectId: string, viewId: string, config: ViewConfig, layout: "table" | "board") {
  const q = queryFromConfig(config, layout)
  return JSON.stringify({ projectId, viewId, q })
}

export function operatorsFor(type: string): string[] {
  switch (type) {
    case "Number": case "Date": return ["gte", "lte", "eq", "isEmpty"]
    case "Boolean": case "SingleSelect": case "URL": return ["eq", "isEmpty"]
    case "Text": return ["eq", "contains", "isEmpty"]
    case "MultiSelect": return ["any", "all", "isEmpty"]
    default: return ["isEmpty"]
  }
}

export const OPERATOR_LABELS: Record<string, string> = {
  eq: "等于", contains: "包含", gte: "大于等于", lte: "小于等于",
  any: "包含任一", all: "包含全部", isEmpty: "为空"
}

export function defaultValueFor(field: Field): unknown {
  if (field.type === "Number") return 0
  if (field.type === "Boolean") return false
  if (field.type === "Date") return new Date().toISOString().slice(0, 10)
  if (field.type === "SingleSelect" || field.type === "MultiSelect") return field.choices[0]?.id ?? ""
  return ""
}

export function newCondition(fields: Field[]): FilterNode {
  const field = fields.find(f => !f.disabled) ?? fields[0]
  const op = field ? operatorsFor(field.type)[0] : "eq"
  const node: FilterNode = { op, fieldId: field?.id }
  if (field && op !== "isEmpty") node.value = defaultValueFor(field)
  return node
}

export function validFilter(node: FilterNode | null | undefined): FilterNode | undefined {
  if (!node) return undefined
  if (node.op === "and" || node.op === "or") {
    const children = (node.children ?? []).map(validFilter).filter((x): x is FilterNode => !!x)
    return children.length ? { op: node.op, children } : undefined
  }
  if (!node.fieldId) return undefined
  if (node.op === "isEmpty") return { op: node.op, fieldId: node.fieldId }
  return { op: node.op, fieldId: node.fieldId, value: node.value }
}

export function replaceFieldEverywhere(config: ViewConfig, oldId: string, oldField: Field | undefined, newField: Field): ViewConfig {
  const replaceFilter = (node: FilterNode): FilterNode => {
    if (node.op === "and" || node.op === "or")
      return { ...node, children: (node.children ?? []).map(replaceFilter) }
    if (node.fieldId !== oldId) return node
    const op = operatorsFor(newField.type).includes(node.op) ? node.op : operatorsFor(newField.type)[0]
    let value = node.value
    if (op !== "isEmpty") {
      const sameType = oldField?.type === newField.type
      if (newField.type === "SingleSelect" || newField.type === "MultiSelect" || !sameType) value = defaultValueFor(newField)
    }
    return { op, fieldId: newField.id, ...(op === "isEmpty" ? {} : { value }) }
  }
  const newId = newField.id
  return {
    ...config,
    filter: config.filter ? replaceFilter(config.filter) : config.filter,
    sortBy: config.sortBy === oldId ? newId : config.sortBy,
    groupBy: config.groupBy === oldId ? newId : config.groupBy,
    columns: config.columns?.map(c => c.fieldId === oldId ? { ...c, fieldId: newId } : c),
    cardFields: config.cardFields?.map(id => id === oldId ? newId : id)
  }
}

export function issueMessage(issue: ViewIssue): string {
  return issue.code === "field_disabled" ? "引用了已停用的字段" : "引用了不存在的字段"
}

export function fieldById(project: Project | undefined, id: string | null | undefined) {
  return id ? project?.fields.find(f => f.id === id) : undefined
}
