import { For, Show, createEffect, createSignal, onCleanup } from "solid-js"
import { useParams } from "@solidjs/router"
import {
  Archive, ArchiveRestore, Copy, FileText, List, Plus, Save, Settings2, ShieldAlert, Trash2, Users, Webhook, X,
  createElement
} from "lucide"
import {
  api, errorMessage, type Choice, type Field, type Member, type Project, type SavedView, type TrashedItem
} from "./api"
import { useAuth } from "./Auth"
import { ExternalEventsSection } from "./ExternalEventsSection"
import { MarkdownEditor } from "./MarkdownEditor"
import { FIELD_TYPES } from "./query"
import { SettingsLayout, type SettingsNavItem } from "./SettingsLayout"
import { ConfirmDialog, ErrorState, Spinner, isImeEvent, notify } from "./ui"

const TYPES = ["SingleSelect", "MultiSelect", "Text", "Number", "Boolean", "Date", "URL", "User"]
const ROLES = ["Owner", "Editor", "Viewer"]
const SECTIONS = ["general", "fields", "members", "views", "integrations", "trash", "danger"]

const PROJECT_NAV: SettingsNavItem[] = [
  { id: "general", label: "基本信息", href: "general", icon: FileText },
  { id: "fields", label: "字段与选项", href: "fields", icon: List },
  { id: "members", label: "项目成员", href: "members", icon: Users },
  { id: "views", label: "视图管理", href: "views", icon: Settings2 },
  { id: "integrations", label: "外部事件", href: "integrations", icon: Webhook },
  { id: "trash", label: "回收站", href: "trash", icon: Trash2 },
  { id: "danger", label: "危险操作", href: "danger", icon: ShieldAlert }
]

function GeneralSection(props: {
  project: Project
  canEdit: boolean
  onProjectChange: (project: Project) => void
}) {
  const [name, setName] = createSignal(props.project.name)
  const [description, setDescription] = createSignal(props.project.description)
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal("")
  const [saved, setSaved] = createSignal(false)

  createEffect(() => props.project.id, () => {
    setName(props.project.name)
    setDescription(props.project.description)
    setSaved(false); setError("")
  })

  async function save() {
    if (busy() || !props.canEdit) return
    setBusy(true); setError(""); setSaved(false)
    try {
      const updated = await api.updateProject(props.project.id, { name: name().trim(), description: description() })
      props.onProjectChange(updated)
      setSaved(true)
    } catch (e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }

  return <section class="settings-section" aria-label="基本信息"
    onKeyDown={e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && props.canEdit) {
        e.preventDefault(); e.stopPropagation(); void save()
      }
    }}>
    <h2>基本信息</h2>
    <Show when={!props.canEdit}><p class="hint">仅项目 Owner 可以修改项目名称、描述和归档状态。</p></Show>
    <label class="field-label">项目名称
      <input aria-label="项目名称" value={name()} disabled={!props.canEdit}
        onInput={e => { setName(e.currentTarget.value); setSaved(false) }} />
    </label>
    <div class="field-label">项目描述（Markdown）
      <MarkdownEditor value={description()} label="项目描述" rows={5}
        onChange={value => { setDescription(value); setSaved(false) }} />
    </div>
    <Show when={error()}><p class="inline-error" role="alert">{error()}</p></Show>
    <div class="row-actions">
      <button type="button" class="btn btn-primary" disabled={busy() || !props.canEdit}
        title={props.canEdit ? "保存项目 (Ctrl+S)" : "仅 Owner 可保存"} onClick={() => void save()}>
        {createElement(Save)}保存项目
      </button>
      <Show when={saved()}><span class="hint" role="status">已保存</span></Show>
    </div>
  </section>
}

function ChoiceItem(props: {
  projectId: string
  field: Field
  choice: Choice
  canManage: boolean
  onRefresh: () => Promise<void>
  onError: (message: string) => void
  onRequestDelete: (field: Field, choice: Choice) => void
}) {
  const [name, setName] = createSignal(props.choice.name)
  const others = () => props.field.choices.filter(c => c.id !== props.choice.id)
  createEffect(() => props.choice.id, () => { setName(props.choice.name) })

  async function save() {
    if (!props.canManage) return
    const value = name().trim()
    if (!value) return
    try {
      await api.updateChoice(props.projectId, props.field.id, props.choice.id, { name: value })
      await props.onRefresh()
    } catch (e) { props.onError(errorMessage(e)) }
  }

  return <div class="choice-row">
    <input aria-label={`选项名称 ${props.choice.name}`} value={name()} disabled={!props.canManage}
      onInput={e => setName(e.currentTarget.value)}
      onKeyDown={e => {
        if (e.key === "Enter" && !isImeEvent(e)) { e.preventDefault(); void save() }
      }} />
    <Show when={props.canManage}>
      <button type="button" class="icon-btn" aria-label={`保存选项 ${props.choice.name}`} title="保存选项"
        onClick={() => void save()}>{createElement(Save)}</button>
      <button type="button" class="icon-btn" aria-label={`删除选项 ${props.choice.name}`} title="删除选项"
        disabled={others().length === 0} onClick={() => props.onRequestDelete(props.field, props.choice)}>
        {createElement(Trash2)}
      </button>
    </Show>
  </div>
}

function FieldCard(props: {
  projectId: string
  field: Field
  canManage: boolean
  onRefresh: () => Promise<void>
  onError: (message: string) => void
  onRequestDeleteChoice: (field: Field, choice: Choice) => void
}) {
  const [name, setName] = createSignal(props.field.name)
  const [choiceName, setChoiceName] = createSignal("")
  const [composing, setComposing] = createSignal(false)
  const isSelect = () => props.field.type === "SingleSelect" || props.field.type === "MultiSelect"
  createEffect(() => props.field.id, () => { setName(props.field.name) })

  async function saveName() {
    if (!props.canManage) return
    const value = name().trim()
    if (!value) return
    try {
      await api.updateField(props.projectId, props.field.id, { name: value })
      await props.onRefresh()
    } catch (e) { props.onError(errorMessage(e)) }
  }

  async function toggleDisabled() {
    if (!props.canManage) return
    try {
      await api.updateField(props.projectId, props.field.id, { disabled: !props.field.disabled })
      await props.onRefresh()
    } catch (e) { props.onError(errorMessage(e)) }
  }

  async function addChoice() {
    if (!props.canManage) return
    const value = choiceName().trim()
    if (!value) return
    try {
      await api.addChoice(props.projectId, props.field.id, { name: value })
      setChoiceName("")
      await props.onRefresh()
    } catch (e) { props.onError(errorMessage(e)) }
  }

  return <article class="field-card" data-field-id={props.field.id}>
    <header class="field-card-head">
      <div>
        <strong>{props.field.name}</strong>
        <small>{FIELD_TYPES[props.field.type] ?? props.field.type} · {props.field.key}{props.field.disabled ? " · 已停用" : ""}</small>
      </div>
      <div class="row-actions">
        <Show when={props.canManage}>
          <button type="button" class="icon-btn" aria-label={`停用或启用 ${props.field.name}`}
            title={props.field.key === "status" ? "状态为必需字段，不能停用" : props.field.disabled ? "启用字段" : "停用字段"}
            disabled={props.field.key === "status"} onClick={() => void toggleDisabled()}>
            {createElement(props.field.disabled ? ArchiveRestore : Archive)}
          </button>
        </Show>
      </div>
    </header>
    <div class="field-name-row">
      <input class="grow" aria-label={`字段名 ${props.field.name}`} value={name()} disabled={!props.canManage}
        onInput={e => setName(e.currentTarget.value)}
        onKeyDown={e => { if (e.key === "Enter" && !isImeEvent(e)) { e.preventDefault(); void saveName() } }} />
      <Show when={props.canManage}>
        <button type="button" class="btn btn-small" aria-label={`保存字段名 ${props.field.name}`}
          onClick={() => void saveName()}>{createElement(Save)}保存名称</button>
      </Show>
    </div>
    <Show when={isSelect()}>
      <div class="choices-card">
        {props.field.choices.map(choice => <ChoiceItem projectId={props.projectId} field={props.field}
          choice={choice} canManage={props.canManage} onRefresh={props.onRefresh}
          onError={props.onError} onRequestDelete={props.onRequestDeleteChoice} />)}
        <Show when={props.canManage}>
          <div class="row-actions">
            <input class="grow" aria-label={`新选项 ${props.field.name}`} placeholder="新选项名称"
              value={choiceName()} onInput={e => setChoiceName(e.currentTarget.value)}
              onCompositionStart={() => setComposing(true)}
              onCompositionEnd={() => setComposing(false)}
              onKeyDown={e => {
                if (e.key === "Enter") {
                  if (isImeEvent(e) || composing()) { e.preventDefault(); return }
                  e.preventDefault(); void addChoice()
                }
              }} />
            <button type="button" class="btn btn-small" aria-label={`添加选项 ${props.field.name}`}
              onClick={() => void addChoice()}>{createElement(Plus)}选项</button>
          </div>
        </Show>
      </div>
    </Show>
  </article>
}

function FieldsSection(props: {
  project: Project
  canManage: boolean
  onRefresh: () => Promise<void>
}) {
  const [fieldName, setFieldName] = createSignal("")
  const [fieldType, setFieldType] = createSignal("Text")
  const [choicesText, setChoicesText] = createSignal("")
  const [error, setError] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  const [pendingDelete, setPendingDelete] = createSignal<{
    field: Field; choice: Choice; count: number; isDefault: boolean; replacement: string
  } | null>(null)

  function generatedKey(): string {
    const existing = new Set(props.project.fields.map(f => f.key.toLowerCase()))
    const base = fieldName().trim().toLowerCase()
      .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || `field_${props.project.fields.length + 1}`
    let key = base
    let index = 2
    while (existing.has(key)) key = `${base}_${index++}`
    return key
  }

  async function addField() {
    if (!props.canManage || busy()) return
    const label = fieldName().trim()
    if (!label) return
    setBusy(true); setError("")
    try {
      const isSelect = fieldType() === "SingleSelect" || fieldType() === "MultiSelect"
      const choices = isSelect
        ? choicesText().split(/[,，]/).map(s => s.trim()).filter(Boolean)
        : null
      await api.addField(props.project.id, { key: generatedKey(), name: label, type: fieldType(), choices })
      setFieldName(""); setChoicesText("")
      await props.onRefresh()
    } catch (e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }

  async function requestDeleteChoice(field: Field, choice: Choice) {
    setError("")
    try {
      const impact = await api.choiceImpact(props.project.id, field.id, choice.id)
      const others = field.choices.filter(c => c.id !== choice.id)
      setPendingDelete({
        field, choice, count: impact.count, isDefault: impact.isDefault,
        replacement: others[0]?.id ?? ""
      })
    } catch (e) { setError(errorMessage(e)) }
  }

  async function confirmDeleteChoice() {
    const pending = pendingDelete()
    if (!pending || busy()) return
    setBusy(true); setError("")
    try {
      const needsReplacement = pending.count > 0 || pending.isDefault
      await api.deleteChoice(props.project.id, pending.field.id, pending.choice.id,
        needsReplacement ? pending.replacement : undefined)
      setPendingDelete(null)
      await props.onRefresh()
    } catch (e) { setError(errorMessage(e)); setPendingDelete(null) }
    finally { setBusy(false) }
  }

  return <section class="settings-section" aria-label="字段与选项">
    <h2>字段与选项</h2>
    <Show when={!props.canManage}><p class="hint">仅项目 Owner 可以新增、改名、停用字段及调整选项。</p></Show>
    <Show when={error()}><p class="inline-error" role="alert">{error()}</p></Show>
    <Show when={props.canManage}>
      <div class="field-add-grid">
        <label class="field-label">字段名称
          <input aria-label="新字段名称" placeholder="例如 估算" value={fieldName()}
            onInput={e => setFieldName(e.currentTarget.value)} />
        </label>
        <label class="field-label">类型
          <select aria-label="新字段类型" value={fieldType()}
            onChange={e => setFieldType(e.currentTarget.value)}>
            {TYPES.map(t => <option value={t}>{FIELD_TYPES[t] ?? t}</option>)}
          </select>
        </label>
        <Show when={fieldType() === "SingleSelect" || fieldType() === "MultiSelect"}>
          <label class="field-label">选项（逗号分隔）
            <input aria-label="新字段选项" placeholder="低，中，高" value={choicesText()}
              onInput={e => setChoicesText(e.currentTarget.value)} />
          </label>
        </Show>
      </div>
      <div class="row-actions">
        <button type="button" class="btn btn-primary" aria-label="添加字段" disabled={busy()}
          onClick={() => void addField()}>{createElement(Plus)}添加字段</button>
        <span class="hint">字段定义由项目内全部视图共享；列显隐在视图内调整。</span>
      </div>
    </Show>
    <div class="field-list">
      {props.project.fields.map(field => <FieldCard projectId={props.project.id} field={field}
        canManage={props.canManage} onRefresh={props.onRefresh} onError={setError}
        onRequestDeleteChoice={requestDeleteChoice} />)}
    </div>
    <Show when={pendingDelete()}>
      <ConfirmDialog title={`删除选项 ${pendingDelete()!.choice.name}`}
        message={pendingDelete()!.count > 0 || pendingDelete()!.isDefault
          ? `该选项被 ${pendingDelete()!.count} 个工作项使用${pendingDelete()!.isDefault ? "，且是字段默认值" : ""}。删除前必须选择替代选项。`
          : "该选项当前未被使用。删除后无法恢复，但会保留字段定义。"}
        confirmLabel={pendingDelete()!.count > 0 || pendingDelete()!.isDefault ? "删除并迁移" : "删除选项"}
        danger busy={busy()}
        confirmDisabled={(pendingDelete()!.count > 0 || pendingDelete()!.isDefault) && !pendingDelete()!.replacement}
        onCancel={() => setPendingDelete(null)} onConfirm={() => void confirmDeleteChoice()}>
        <Show when={pendingDelete()!.count > 0 || pendingDelete()!.isDefault}>
          <label class="field-label">替代选项
            <select aria-label={`替代选项 ${pendingDelete()!.choice.name}`}
              value={pendingDelete()!.replacement}
              onChange={e => setPendingDelete(old => old ? { ...old, replacement: e.currentTarget.value } : old)}>
              {pendingDelete()!.field.choices.filter(c => c.id !== pendingDelete()!.choice.id)
                .map(c => <option value={c.id}>{c.name}</option>)}
            </select>
          </label>
        </Show>
      </ConfirmDialog>
    </Show>
  </section>
}

function MembersSection(props: {
  projectId: string
  members: Member[]
  canManage: boolean
  onRefresh: () => Promise<void>
}) {
  const [username, setUsername] = createSignal("")
  const [role, setRole] = createSignal("Editor")
  const [error, setError] = createSignal("")
  const [busy, setBusy] = createSignal(false)

  async function run(action: () => Promise<unknown>) {
    if (!props.canManage || busy()) return
    setBusy(true); setError("")
    try {
      await action()
      await props.onRefresh()
    } catch (e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }

  async function addMember() {
    const name = username().trim()
    if (!name) return
    await run(async () => {
      await api.addMember(props.projectId, { username: name, role: role() })
      setUsername("")
    })
  }

  return <section class="settings-section" aria-label="项目成员">
    <h2>项目成员</h2>
    <Show when={error()}><p class="inline-error" role="alert">{error()}</p></Show>
    <Show when={props.canManage} fallback={<p class="hint">仅项目 Owner 可以变更成员与角色。</p>}>
      <div class="member-list">
        {props.members.map(member => <div class="member-row" data-member-id={member.userId}>
          <span class="grow">{member.displayName} <small>@{member.username}</small></span>
          <select aria-label={`成员角色 ${member.username}`} value={member.role} disabled={busy()}
            onChange={e => void run(() => api.updateMember(props.projectId, member.userId, e.currentTarget.value))}>
            {ROLES.map(item => <option value={item}>{item}</option>)}
          </select>
          <button type="button" class="icon-btn" aria-label={`移除成员 ${member.username}`}
            title="移除成员" disabled={busy()}
            onClick={() => void run(() => api.deleteMember(props.projectId, member.userId))}>
            {createElement(Trash2)}
          </button>
        </div>)}
      </div>
      <div class="row-actions">
        <input class="grow" aria-label="成员用户名" placeholder="已有用户的用户名"
          value={username()} onInput={e => setUsername(e.currentTarget.value)} />
        <select aria-label="成员角色" value={role()} onChange={e => setRole(e.currentTarget.value)}>
          {ROLES.map(item => <option value={item}>{item}</option>)}
        </select>
        <button type="button" class="btn" disabled={busy()} onClick={() => void addMember()}>
          {createElement(Plus)}添加成员
        </button>
      </div>
    </Show>
  </section>
}

function ViewRow(props: {
  projectId: string
  view: SavedView
  total: number
  canManage: boolean
  onRefresh: () => Promise<void>
  onError: (message: string) => void
}) {
  const [name, setName] = createSignal(props.view.name)
  const [confirmDelete, setConfirmDelete] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  createEffect(() => props.view.id, () => { setName(props.view.name) })

  async function rename() {
    const value = name().trim()
    if (!value || busy()) return
    setBusy(true)
    try {
      await api.updateView(props.projectId, props.view.id, { name: value })
      await props.onRefresh()
    } catch (e) { props.onError(errorMessage(e)) }
    finally { setBusy(false) }
  }

  async function copy() {
    if (busy()) return
    setBusy(true)
    try {
      const copied = await api.copyView(props.projectId, props.view.id, {})
      await props.onRefresh()
      notify(`已复制视图：${copied.name}`)
    } catch (e) { props.onError(errorMessage(e)) }
    finally { setBusy(false) }
  }

  async function remove() {
    if (busy()) return
    setBusy(true)
    try {
      await api.deleteView(props.projectId, props.view.id)
      setConfirmDelete(false)
      await props.onRefresh()
      notify("已删除视图")
    } catch (e) { props.onError(errorMessage(e)); setConfirmDelete(false) }
    finally { setBusy(false) }
  }

  return <article class="view-settings-row" data-view-id={props.view.id}>
    <div class="row-actions">
      <a class="link view-open-link" href={`/projects/${props.projectId}/views/${props.view.id}`}>
        打开视图 {props.view.name}
      </a>
      <span class="badge">{props.view.config.layout === "board" ? "看板" : "表格"}</span>
      <Show when={props.view.issues.length > 0}><span class="badge issue-badge">待修复引用</span></Show>
    </div>
    <Show when={props.canManage}>
      <div class="row-actions">
        <input class="grow" aria-label={`视图名称 ${props.view.name}`} value={name()}
          onInput={e => setName(e.currentTarget.value)} />
        <button type="button" class="btn btn-small" aria-label={`保存视图名称 ${props.view.name}`}
          disabled={busy()} onClick={() => void rename()}>{createElement(Save)}保存名称</button>
        <button type="button" class="btn btn-small" aria-label={`复制视图 ${props.view.name}`}
          disabled={busy()} onClick={() => void copy()}>{createElement(Copy)}复制</button>
        <button type="button" class="btn btn-small btn-danger" aria-label={`删除视图 ${props.view.name}`}
          disabled={busy() || props.total <= 1} title={props.total <= 1 ? "至少保留一个视图" : "删除视图"}
          onClick={() => setConfirmDelete(true)}>{createElement(Trash2)}删除</button>
      </div>
    </Show>
    <Show when={confirmDelete()}>
      <ConfirmDialog title="删除视图" message={`确认删除视图“${props.view.name}”？工作项数据不会被删除。`}
        confirmLabel="确认删除视图" danger busy={busy()}
        onCancel={() => setConfirmDelete(false)} onConfirm={() => void remove()} />
    </Show>
  </article>
}

function ViewsSection(props: {
  project: Project
  views: SavedView[]
  canManage: boolean
  onRefresh: () => Promise<void>
}) {
  const [newName, setNewName] = createSignal("")
  const [error, setError] = createSignal("")
  const [busy, setBusy] = createSignal(false)

  async function create() {
    const value = newName().trim()
    if (!value || busy() || !props.canManage) return
    setBusy(true); setError("")
    try {
      await api.createView(props.project.id, { name: value })
      setNewName("")
      await props.onRefresh()
    } catch (e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }

  return <section class="settings-section" aria-label="视图管理">
    <h2>视图管理</h2>
    <p class="hint">这里管理共享视图的名称、复制与删除；列显隐、宽度和布局切换在视图工作区内调整。</p>
    <Show when={error()}><p class="inline-error" role="alert">{error()}</p></Show>
    <Show when={props.canManage} fallback={<p class="hint">只读成员可以查看共享视图名称，不能创建或修改。</p>}>
      <div class="row-actions">
        <input class="grow" aria-label="新视图名称" placeholder="新视图名称" value={newName()}
          onInput={e => setNewName(e.currentTarget.value)} />
        <button type="button" class="btn btn-primary" disabled={busy() || !newName().trim()}
          onClick={() => void create()}>{createElement(Plus)}创建视图</button>
      </div>
    </Show>
    <div class="view-settings-list">
      {props.views.map(view => <ViewRow projectId={props.project.id} view={view} total={props.views.length}
        canManage={props.canManage} onRefresh={props.onRefresh} onError={setError} />)}
    </div>
  </section>
}

function DangerSection(props: {
  project: Project
  canManage: boolean
  onProjectChange: (project: Project) => void
}) {
  const [archiveOpen, setArchiveOpen] = createSignal(false)
  const [confirmName, setConfirmName] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal("")

  async function archive() {
    if (busy() || confirmName().trim() !== props.project.name) return
    setBusy(true); setError("")
    try {
      const updated = await api.archiveProject(props.project.id, true)
      props.onProjectChange(updated)
      setArchiveOpen(false); setConfirmName("")
      notify("项目已归档")
    } catch (e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }

  async function restore() {
    if (busy()) return
    setBusy(true); setError("")
    try {
      const updated = await api.archiveProject(props.project.id, false)
      props.onProjectChange(updated)
      notify("项目已恢复")
    } catch (e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }

  return <section class="settings-section danger-section" aria-label="危险操作">
    <h2>危险操作</h2>
    <p class="hint">工作项和字段不提供永久删除，继续使用归档与停用语义保留历史、编号和评论。项目归档后只读且默认从项目首页隐藏。</p>
    <Show when={error()}><p class="inline-error" role="alert">{error()}</p></Show>
    <Show when={props.project.archivedAt} fallback={
      <Show when={props.canManage} fallback={<p class="hint">仅项目 Owner 可以归档或恢复项目。</p>}>
        <button type="button" class="btn btn-danger" onClick={() => { setConfirmName(""); setError(""); setArchiveOpen(true) }}>
          {createElement(Archive)}归档项目
        </button>
      </Show>
    }>
      <Show when={props.canManage} fallback={<p class="hint">仅项目 Owner 可以归档或恢复项目。</p>}>
        <button type="button" class="btn" disabled={busy()} onClick={() => void restore()}>
          {createElement(ArchiveRestore)}恢复项目
        </button>
      </Show>
    </Show>
    <Show when={archiveOpen()}>
      <ConfirmDialog title="归档项目" danger busy={busy()}
        message={`归档后默认只读并从项目首页隐藏。请输入项目名称“${props.project.name}”确认。`}
        confirmLabel="确认归档项目"
        confirmDisabled={confirmName().trim() !== props.project.name}
        onCancel={() => { setArchiveOpen(false); setConfirmName("") }}
        onConfirm={() => void archive()}>
        <label class="field-label">输入项目名称确认
          <input aria-label="确认项目名称" value={confirmName()}
            onInput={e => setConfirmName(e.currentTarget.value)} />
        </label>
      </ConfirmDialog>
    </Show>
  </section>
}

function TrashSection(props: { project: Project }) {
  const [items, setItems] = createSignal<TrashedItem[]>([])
  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal("")
  const [restoring, setRestoring] = createSignal("")
  let seq = 0

  async function refresh(projectId: string) {
    const token = ++seq
    try {
      const list = await api.listTrash(projectId)
      if (token === seq) { setItems(list); setError("") }
    } catch (e) {
      if (token === seq) { setItems([]); setError(errorMessage(e)) }
    } finally {
      if (token === seq) setLoading(false)
    }
  }

  createEffect(() => props.project.id, id => {
    setItems([])
    setLoading(true)
    void refresh(id)
    const source = new EventSource(`/api/v1/projects/${id}/events`)
    const sync = () => { void refresh(id) }
    source.onopen = sync
    for (const event of ["item.changed", "member.changed", "access.revoked"])
      source.addEventListener(event, sync)
    onCleanup(() => { seq++; source.close() })
  })

  async function restore(item: TrashedItem) {
    const id = props.project.id
    if (restoring() || props.project.archivedAt) return
    setRestoring(item.id)
    try {
      await api.restoreTrashedItem(id, item.id, item.version)
      if (props.project.id !== id) return
      await refresh(id)
      notify(item.isArchived ? "工作项已恢复到归档查询" : "工作项已恢复")
    } catch (e) {
      if (props.project.id !== id) return
      await refresh(id)
      notify(errorMessage(e))
    } finally { setRestoring("") }
  }

  return <section class="settings-section" aria-label="回收站">
    <h2>回收站</h2>
    <Show when={props.project.archivedAt}><p>项目归档期间仅可查看回收站。</p></Show>
    <Show when={error()}>
      <p class="inline-error" role="alert">{error()}</p>
      <button type="button" class="btn" onClick={() => void refresh(props.project.id)}>重试</button>
    </Show>
    <Show when={loading()}><Spinner label="正在加载回收站" /></Show>
    <Show when={!loading() && !error() && items().length === 0}><p>回收站为空。</p></Show>
    <div class="view-settings-list">
      <For each={items()}>{item =>
        <article class="view-settings-row">
          <div>
            <strong>#{item.number} {item.title}</strong>
            <p>{item.isArchived ? "删除前已归档" : "删除前未归档"}</p>
          </div>
          <button type="button" class="btn btn-small" aria-label={`恢复工作项 #${item.number} ${item.title}`}
            disabled={!!restoring() || !!props.project.archivedAt} onClick={() => void restore(item)}>
            {restoring() === item.id ? "正在恢复…" : "恢复工作项"}
          </button>
        </article>
      }</For>
    </div>
  </section>
}

export function ProjectSettingsPage() {
  const params = useParams()
  const auth = useAuth()
  const projectId = () => String(params.projectId ?? "")
  const active = () => String(params.section ?? "general")
  const [project, setProject] = createSignal<Project>()
  const [members, setMembers] = createSignal<Member[]>([])
  const [views, setViews] = createSignal<SavedView[]>([])
  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal("")
  let seq = 0

  async function loadAll(initial = false) {
    const id = projectId()
    if (!id) return
    const token = ++seq
    if (initial) setLoading(true)
    setError("")
    try {
      const [proj, memberList, viewList] = await Promise.all([
        api.getProject(id), api.listMembers(id), api.listViews(id)
      ])
      if (token !== seq) return
      setProject(proj); setMembers(memberList); setViews(viewList)
    } catch (e) {
      if (token !== seq) return
      setProject(undefined); setError(errorMessage(e))
    } finally {
      if (token === seq) setLoading(false)
    }
  }

  async function refreshProject() {
    const id = projectId()
    try {
      const fresh = await api.getProject(id)
      setProject(fresh)
    } catch (e) { setError(errorMessage(e)) }
  }

  async function refreshMembers() {
    try { setMembers(await api.listMembers(projectId())) }
    catch (e) { setError(errorMessage(e)) }
  }

  async function refreshViews() {
    try { setViews(await api.listViews(projectId())) }
    catch (e) { setError(errorMessage(e)) }
  }

  createEffect(() => projectId(), () => { void loadAll(true) })
  onCleanup(() => { seq++ })

  const role = () => members().find(m => m.userId === auth.user()?.id)?.role ?? "Viewer"
  const canManageFields = () => role() === "Owner"
  const canManageViews = () => role() === "Owner" || role() === "Editor"
  const base = () => `/projects/${projectId()}/settings`
  const nav = () => PROJECT_NAV.filter(item => item.id !== "trash" || canManageFields())
    .map(item => ({ ...item, href: `${base()}/${item.href}` }))

  return <SettingsLayout title={project() ? `${project()!.name} · 项目设置` : "项目设置"}
    navLabel="项目设置导航" nav={nav()} active={active()}
    returnHref={projectId() ? `/projects/${projectId()}` : "/"} returnLabel="返回项目">
    <Show when={!loading()} fallback={<div class="loading-panel"><Spinner label="正在加载项目设置" /><p>正在加载项目设置…</p></div>}>
      <Show when={project()} fallback={
        <ErrorState title="无法打开项目设置" message={error() || "项目不存在或当前账户无权访问。"}
          backHref="/" backLabel="返回项目列表" />
      }>
        <Show when={SECTIONS.includes(active())} fallback={
          <ErrorState title="设置分组不存在" message="该项目设置分组不存在。"
            backHref={`${base()}/general`} backLabel="返回项目设置" />
        }>
          <Show when={active() === "general"}>
            <GeneralSection project={project()!} canEdit={canManageFields()}
              onProjectChange={updated => setProject(updated)} />
          </Show>
          <Show when={active() === "fields"}>
            <FieldsSection project={project()!} canManage={canManageFields()} onRefresh={refreshProject} />
          </Show>
          <Show when={active() === "members"}>
            <MembersSection projectId={projectId()} members={members()} canManage={canManageFields()}
              onRefresh={refreshMembers} />
          </Show>
          <Show when={active() === "views"}>
            <ViewsSection project={project()!} views={views()} canManage={canManageViews()}
              onRefresh={refreshViews} />
          </Show>
          <Show when={active() === "integrations"}>
            <ExternalEventsSection projectId={projectId()} project={project()!} canManage={canManageFields()} />
          </Show>
          <Show when={active() === "danger"}>
            <DangerSection project={project()!} canManage={canManageFields()}
              onProjectChange={updated => setProject(updated)} />
          </Show>
          <Show when={active() === "trash"}>
            <Show when={canManageFields()} fallback={<p role="alert">当前角色无权查看回收站。</p>}>
              <TrashSection project={project()!} />
            </Show>
          </Show>
        </Show>
      </Show>
    </Show>
  </SettingsLayout>
}
