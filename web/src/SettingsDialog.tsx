import { createSignal, onSettled, Show } from "solid-js"
import { Archive, ArchiveRestore, Plus, Save, Trash2, UserPlus, X, createElement } from "lucide"
import { api, errorMessage, type Choice, type Field, type Member, type Project, type ToolToken, type ViewConfig } from "./api"
import { FIELD_TYPES } from "./query"

const TYPES = ["SingleSelect", "MultiSelect", "Text", "Number", "Boolean", "Date", "URL", "User"]
const ROLES = ["Owner", "Editor", "Viewer"]

function ChoiceItem(props: {
  projectId: string
  field: Field
  choice: Choice
  onRefresh: () => Promise<void>
  onError: (message: string) => void
}) {
  const [name, setName] = createSignal(() => props.choice.name)
  const others = () => props.field.choices.filter(c => c.id !== props.choice.id)
  async function save() {
    try {
      await api.updateChoice(props.projectId, props.field.id, props.choice.id, { name: name() })
      await props.onRefresh()
    } catch (e) { props.onError(errorMessage(e)) }
  }
  async function remove() {
    if (!others().length) return
    try {
      await api.deleteChoice(props.projectId, props.field.id, props.choice.id, others()[0].id)
      await props.onRefresh()
    } catch (e) { props.onError(errorMessage(e)) }
  }
  return <div class="choice-row">
    <input aria-label={`选项名称 ${props.choice.name}`} value={name()}
      onInput={e => setName(e.currentTarget.value)} />
    <button type="button" class="icon-btn" aria-label={`保存选项 ${props.choice.name}`} title="保存选项"
      onClick={() => void save()}>{createElement(Save)}</button>
    <button type="button" class="icon-btn" aria-label={`删除选项 ${props.choice.name}`} title="删除选项"
      disabled={others().length === 0} onClick={() => void remove()}>{createElement(Trash2)}</button>
  </div>
}

function FieldCard(props: {
  projectId: string
  field: Field
  onRefresh: () => Promise<void>
  onError: (message: string) => void
  onRemoved?: (field: Field) => void
}) {
  const [name, setName] = createSignal(() => props.field.name)
  const [choiceName, setChoiceName] = createSignal("")
  const isSelect = () => props.field.type === "SingleSelect" || props.field.type === "MultiSelect"
  async function saveName() {
    try {
      await api.updateField(props.projectId, props.field.id, { name: name() })
      await props.onRefresh()
    } catch (e) { props.onError(errorMessage(e)) }
  }
  async function toggleDisabled() {
    try {
      await api.updateField(props.projectId, props.field.id, { disabled: !props.field.disabled })
      await props.onRefresh()
    } catch (e) { props.onError(errorMessage(e)) }
  }
  async function addChoice() {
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
        <button type="button" class="icon-btn" aria-label={`停用或启用 ${props.field.name}`}
          title={props.field.key === "status" ? "状态为必需字段，不能停用" : props.field.disabled ? "启用字段" : "停用字段"}
          disabled={props.field.key === "status"} onClick={() => void toggleDisabled()}>
          {createElement(props.field.disabled ? ArchiveRestore : Archive)}
        </button>
      </div>
    </header>
    <div class="row-actions">
      <input class="grow" aria-label={`字段名 ${props.field.name}`} value={name()}
        onInput={e => setName(e.currentTarget.value)} />
      <button type="button" aria-label={`保存字段名 ${props.field.name}`} onClick={() => void saveName()}>
        {createElement(Save)}保存名称
      </button>
    </div>
    <Show when={isSelect()}>
      <div class="choices-card">
        {props.field.choices.map(choice => <ChoiceItem projectId={props.projectId} field={props.field}
          choice={choice} onRefresh={props.onRefresh} onError={props.onError} />)}
        <div class="row-actions">
          <input class="grow" aria-label={`新选项 ${props.field.name}`} placeholder="新选项名称"
            value={choiceName()} onInput={e => setChoiceName(e.currentTarget.value)}
            onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); void addChoice() } }} />
          <button type="button" aria-label={`添加选项 ${props.field.name}`} onClick={() => void addChoice()}>
            {createElement(Plus)}选项
          </button>
        </div>
      </div>
    </Show>
  </article>
}

export function SettingsDialog(props: {
  project: Project
  config: ViewConfig
  members: Member[]
  currentRole: string
  onProjectChange: (project: Project) => void
  onConfigChange: (config: ViewConfig) => void
  onMembersChanged: () => Promise<void>
  onClose: () => void
  onError: (message: string) => void
}) {
  const [name, setName] = createSignal(() => props.project.name)
  const [description, setDescription] = createSignal(() => props.project.description)
  const [memberUsername, setMemberUsername] = createSignal("")
  const [memberRole, setMemberRole] = createSignal("Editor")
  const [fieldName, setFieldName] = createSignal("")
  const [fieldType, setFieldType] = createSignal("Text")
  const [choicesText, setChoicesText] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  const [tokens, setTokens] = createSignal<ToolToken[]>([])
  const [tokenName, setTokenName] = createSignal("")
  const [tokenScope, setTokenScope] = createSignal<"read" | "write">("read")
  const [issuedToken, setIssuedToken] = createSignal("")

  async function refreshTokens() {
    try { setTokens(await api.listTokens(props.project.id)) }
    catch (e) { props.onError(errorMessage(e)) }
  }

  async function createToken() {
    setBusy(true)
    try {
      const issued = await api.createToken(props.project.id, tokenScope(), tokenName().trim())
      setIssuedToken(issued.token)
      setTokenName("")
      await refreshTokens()
    } catch (e) { props.onError(errorMessage(e)) }
    finally { setBusy(false) }
  }

  async function revokeToken(id: string) {
    try {
      await api.revokeToken(id)
      await refreshTokens()
    } catch (e) { props.onError(errorMessage(e)) }
  }

  onSettled(() => { void refreshTokens() })

  async function refreshProject() {
    const fresh = await api.getProject(props.project.id)
    props.onProjectChange(fresh)
  }

  async function saveProject() {
    setBusy(true)
    try {
      const updated = await api.updateProject(props.project.id, { name: name(), description: description() })
      props.onProjectChange(updated)
    } catch (e) { props.onError(errorMessage(e)) }
    finally { setBusy(false) }
  }

  async function toggleProjectArchive() {
    setBusy(true)
    try {
      const updated = await api.archiveProject(props.project.id, !props.project.archivedAt)
      props.onProjectChange(updated)
    } catch (e) { props.onError(errorMessage(e)) }
    finally { setBusy(false) }
  }

  function generatedKey(): string {
    const existing = new Set(props.project.fields.map(f => f.key.toLowerCase()))
    const base = fieldName().trim().toLowerCase()
      .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || `field_${props.project.fields.length + 1}`
    let key = base
    let index = 2
    while (existing.has(key)) key = `${base}_${index++}`
    return key
  }

  async function addMember() {
    const username = memberUsername().trim()
    if (!username) return
    try {
      await api.addMember(props.project.id, { username, role: memberRole() })
      setMemberUsername("")
      await props.onMembersChanged()
    } catch (e) { props.onError(errorMessage(e)) }
  }

  async function changeMemberRole(userId: string, role: string) {
    try {
      await api.updateMember(props.project.id, userId, role)
      await props.onMembersChanged()
    } catch (e) { props.onError(errorMessage(e)) }
  }

  async function removeMember(userId: string) {
    try {
      await api.deleteMember(props.project.id, userId)
      await props.onMembersChanged()
    } catch (e) { props.onError(errorMessage(e)) }
  }

  async function addField() {
    const label = fieldName().trim()
    if (!label) return
    setBusy(true)
    try {
      const isSelect = fieldType() === "SingleSelect" || fieldType() === "MultiSelect"
      const choices = isSelect
        ? choicesText().split(/[,，]/).map(s => s.trim()).filter(Boolean)
        : null
      const field = await api.addField(props.project.id, {
        key: generatedKey(), name: label, type: fieldType(), choices
      })
      const fresh = await api.getProject(props.project.id)
      props.onProjectChange(fresh)
      props.onConfigChange({
        ...props.config,
        columns: [...(props.config.columns ?? []), { fieldId: field.id, width: 160, visible: true }]
      })
      setFieldName(""); setChoicesText("")
    } catch (e) { props.onError(errorMessage(e)) }
    finally { setBusy(false) }
  }

  return <div class="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) props.onClose() }}>
    <section class="modal-panel" role="dialog" aria-modal="true" aria-label="项目设置"
      onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); props.onClose() } }}>
      <header class="modal-head">
        <h2>项目设置</h2>
        <button type="button" class="icon-btn" aria-label="关闭项目设置" onClick={() => props.onClose()}>
          {createElement(X)}
        </button>
      </header>
      <div class="settings-scroll">
        <section class="settings-section">
          <h3>项目信息</h3>
          <label class="field-label">项目名称
            <input aria-label="项目名称" value={name()} onInput={e => setName(e.currentTarget.value)} />
          </label>
          <label class="field-label">描述（Markdown）
            <textarea aria-label="项目描述" rows="4" value={description()}
              onInput={e => setDescription(e.currentTarget.value)} />
          </label>
          <div class="row-actions">
            <button type="button" class="btn btn-primary" disabled={busy()} onClick={() => void saveProject()}>
              {createElement(Save)}保存项目
            </button>
            <button type="button" class="btn" disabled={busy()} onClick={() => void toggleProjectArchive()}>
              {createElement(props.project.archivedAt ? ArchiveRestore : Archive)}
              {props.project.archivedAt ? "恢复项目" : "归档项目"}
            </button>
          </div>
        </section>

        <section class="settings-section" aria-label="项目成员">
          <h3>项目成员</h3>
          <Show when={props.currentRole === "Owner"} fallback={<p class="hint">仅项目 Owner 可以变更成员与角色。</p>}>
            <div class="member-list">
              {props.members.map(member => <div class="member-row" data-member-id={member.userId}>
                <span class="grow">{member.displayName} <small>@{member.username}</small></span>
                <select aria-label={`成员角色 ${member.username}`} value={member.role}
                  onChange={e => void changeMemberRole(member.userId, e.currentTarget.value)}>
                  {ROLES.map(role => <option value={role}>{role}</option>)}
                </select>
                <button type="button" class="icon-btn" aria-label={`移除成员 ${member.username}`}
                  title="移除成员" onClick={() => void removeMember(member.userId)}>
                  {createElement(Trash2)}
                </button>
              </div>)}
            </div>
            <div class="row-actions">
              <input class="grow" aria-label="成员用户名" placeholder="已有用户的用户名"
                value={memberUsername()} onInput={e => setMemberUsername(e.currentTarget.value)} />
              <select aria-label="成员角色" value={memberRole()}
                onChange={e => setMemberRole(e.currentTarget.value)}>
                {ROLES.map(role => <option value={role}>{role}</option>)}
              </select>
              <button type="button" class="btn" onClick={() => void addMember()}>
                {createElement(UserPlus)}添加成员
              </button>
            </div>
          </Show>
        </section>

        <section class="settings-section">
          <h3>新增字段</h3>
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
          <button type="button" class="btn btn-primary" aria-label="添加字段" disabled={busy()}
            onClick={() => void addField()}>{createElement(Plus)}添加字段</button>
        </section>

        <section class="settings-section" aria-label="个人工具令牌">
          <h3>个人工具令牌</h3>
          <p class="hint">令牌仅限当前项目，默认只读；明文只在签发时展示一次。外部 Agent 通过 <code>/mcp</code> 使用令牌。</p>
          <div class="row-actions">
            <input class="grow" aria-label="令牌名称" placeholder="例如：交付机器人"
              value={tokenName()} onInput={e => setTokenName(e.currentTarget.value)} />
            <select aria-label="令牌范围" value={tokenScope()}
              onChange={e => setTokenScope(e.currentTarget.value as "read" | "write")}>
              <option value="read">只读</option>
              <option value="write">读写</option>
            </select>
            <button type="button" class="btn btn-primary" aria-label="签发工具令牌"
              disabled={busy()} onClick={() => void createToken()}>
              {createElement(Plus)}签发令牌
            </button>
          </div>
          <Show when={issuedToken()}>
            <div class="banner-error" role="status" aria-label="工具令牌明文">
              <span>仅显示一次，请立即保存：<code>{issuedToken()}</code></span>
              <button type="button" class="btn" onClick={() => setIssuedToken("")}>我已保存</button>
            </div>
          </Show>
          <div class="member-list">
            {tokens().map(token => <div class="member-row" data-token-id={token.id}>
              <span class="grow">
                {token.name} <small>{token.prefix}… · {token.scope === "write" ? "读写" : "只读"}{token.revokedAt ? " · 已撤销" : ""}</small>
              </span>
              <Show when={!token.revokedAt}>
                <button type="button" class="icon-btn" aria-label={`撤销令牌 ${token.name}`}
                  title="撤销令牌" onClick={() => void revokeToken(token.id)}>
                  {createElement(Trash2)}
                </button>
              </Show>
            </div>)}
          </div>
        </section>

        <section class="settings-section">
          <h3>字段与选项</h3>
          <div class="field-list">
            {props.project.fields.map(field => <FieldCard projectId={props.project.id} field={field}
              onRefresh={refreshProject} onError={props.onError} />)}
          </div>
        </section>
      </div>
    </section>
  </div>
}
