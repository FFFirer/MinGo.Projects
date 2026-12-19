import { Show, createSignal, onSettled } from "solid-js"
import { Archive, ArchiveRestore, Pencil, Save, X, createElement } from "lucide"
import { api, errorMessage, type Item, type Project } from "./api"
import { renderMarkdown } from "./markdown"
import { FIELD_TYPES, fieldById } from "./query"

export function DetailDrawer(props: {
  item: Item
  project: Project
  onClose: () => void
  onItemChange: (item: Item) => void
  onError: (message: string) => void
}) {
  let closeRef: HTMLButtonElement | undefined
  const [editing, setEditing] = createSignal(false)
  const [titleDraft, setTitleDraft] = createSignal("")
  const [bodyDraft, setBodyDraft] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  const [localError, setLocalError] = createSignal("")

  onSettled(() => { closeRef?.focus() })

  function beginEdit() {
    setTitleDraft(props.item.title)
    setBodyDraft(props.item.body)
    setLocalError("")
    setEditing(true)
  }

  async function save() {
    setBusy(true); setLocalError("")
    try {
      const saved = await api.updateItem(props.project.id, props.item.id, {
        title: titleDraft(), body: bodyDraft()
      }, props.item.version)
      props.onItemChange(saved)
      setEditing(false)
    } catch (e) {
      const message = errorMessage(e)
      setLocalError(message)
      props.onError(message)
    } finally { setBusy(false) }
  }

  async function toggleArchive() {
    setBusy(true); setLocalError("")
    try {
      const saved = await api.archiveItem(props.project.id, props.item.id, !props.item.isArchived, props.item.version)
      props.onItemChange(saved)
    } catch (e) {
      const message = errorMessage(e)
      setLocalError(message)
      props.onError(message)
    } finally { setBusy(false) }
  }

  return <div class="drawer-backdrop" onClick={e => { if (e.target === e.currentTarget) props.onClose() }}>
    <aside class="detail-drawer" role="dialog" aria-modal="true" aria-label="工作项详情"
      onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); props.onClose() } }}>
      <header class="drawer-head">
        <div>
          <small>#{props.item.number} · {props.item.isArchived ? "已归档" : "活动"}</small>
          <h2>{props.item.title}</h2>
        </div>
        <button ref={closeRef} type="button" class="icon-btn" aria-label="关闭详情"
          onClick={() => props.onClose()}>{createElement(X)}</button>
      </header>
      {localError() && <p role="alert" class="inline-error">{localError()}</p>}
      <Show when={editing()}>
        <div class="drawer-edit">
          <label class="field-label">标题
            <input aria-label="详情标题" value={titleDraft()}
              onInput={e => setTitleDraft(e.currentTarget.value)} />
          </label>
          <label class="field-label">正文（Markdown）
            <textarea aria-label="详情正文" rows="10" value={bodyDraft()}
              onInput={e => setBodyDraft(e.currentTarget.value)} />
          </label>
          <div class="row-actions">
            <button type="button" class="btn btn-primary" disabled={busy()} onClick={() => void save()}>
              {createElement(Save)}保存
            </button>
            <button type="button" disabled={busy()} onClick={() => setEditing(false)}>取消</button>
          </div>
        </div>
      </Show>
      {!editing() && <div class="drawer-body">
        <div class="markdown" aria-label="正文预览" innerHTML={renderMarkdown(props.item.body || "暂无正文")} />
        <section class="drawer-values">
          {props.project.fields.filter(f => !f.disabled).map(f => {
            const value = props.item.values.find(v => v.fieldId === f.id)?.value
            const display = value === undefined ? "未设置"
              : f.type === "SingleSelect" ? (f.choices.find(c => c.id === value)?.name ?? String(value))
              : f.type === "MultiSelect" && Array.isArray(value)
                ? value.map(id => f.choices.find(c => c.id === id)?.name ?? id).join("、")
              : String(value)
            return <div class="drawer-value">
              <dt>{f.name}</dt>
              <dd>{display}</dd>
            </div>
          })}
        </section>
        <div class="row-actions">
          <button type="button" class="btn" onClick={beginEdit}>{createElement(Pencil)}编辑详情</button>
          <button type="button" class="btn" disabled={busy()} onClick={() => void toggleArchive()}>
            {createElement(props.item.isArchived ? ArchiveRestore : Archive)}
            {props.item.isArchived ? "恢复工作项" : "归档工作项"}
          </button>
        </div>
        <div class="drawer-fields">
          {props.item.values.map(v => {
            const f = fieldById(props.project, v.fieldId)
            return f ? <span class="chip">{f.name}：{FIELD_TYPES[f.type] ?? f.type}</span> : null
          })}
        </div>
      </div>}
    </aside>
  </div>
}
