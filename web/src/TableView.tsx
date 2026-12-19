import { createEffect, createSignal, Show } from "solid-js"
import { Eye, Pencil, Plus, createElement } from "lucide"
import { api, ApiError, errorMessage, type Field, type Item, type Member, type Project, type ViewConfig } from "./api"
import { displayFieldValue, fieldValue } from "./query"

type Editing = { itemId: string; column: string; draft: string | string[]; version: number }

export function TableView(props: {
  project: Project
  config: ViewConfig
  members: Member[]
  items: Item[]
  total: number
  hasMore: boolean
  loading: boolean
  onItemChanged: (item: Item) => Promise<void> | void
  onCreateItem: (title: string) => Promise<void>
  onLoadMore: () => void
  onOpenDetail: (item: Item, trigger: HTMLElement) => void
  onReset: () => void
  onError: (message: string) => void
  hasActiveFilter: () => boolean
}) {
  const [editing, setEditing] = createSignal<Editing | null>(null)
  const [cellError, setCellError] = createSignal<{ itemId: string; column: string; message: string } | null>(null)
  const [addError, setAddError] = createSignal("")
  const [adding, setAdding] = createSignal(false)
  let addingGuard = false
  let committing = false
  let tableRef: HTMLDivElement | undefined
  let addInput: HTMLInputElement | undefined
  let pendingFocus: { itemId: string; column: string } | null = null

  createEffect(() => props.items, () => {
    const target = pendingFocus
    if (!target) return
    pendingFocus = null
    queueMicrotask(() => focusCell(target.itemId, target.column))
  })

  const visibleColumns = () => (props.config.columns ?? []).filter(column => {
    if (!column.visible) return false
    const field = props.project.fields.find(f => f.id === column.fieldId)
    return !!field && !field.disabled
  })

  function cellSelector(itemId: string, column: string) {
    return `[data-cell="${itemId}:${column}"]`
  }

  function focusCell(itemId: string, column: string) {
    const root = tableRef
    if (!root) return
    const cell = root.querySelector<HTMLElement>(cellSelector(itemId, column))
    cell?.querySelector<HTMLElement>("button")?.focus()
  }

  function startEdit(item: Item, column: string, field?: Field) {
    let draft: string | string[] = ""
    if (column === "title") draft = item.title
    else if (field) {
      const value = fieldValue(item, field.id)
      if (field.type === "MultiSelect" || field.type === "User") draft = Array.isArray(value) ? [...value as string[]] : []
      else if (field.type === "Boolean") draft = value === undefined ? "" : String(value)
      else draft = value === undefined ? "" : String(value)
    }
    setCellError(null)
    setEditing({ itemId: item.id, column, draft, version: item.version })
  }

  function cancelEdit(item: Item, column: string) {
    setEditing(null)
    setCellError(null)
    pendingFocus = { itemId: item.id, column }
    queueMicrotask(() => focusCell(item.id, column))
  }

  function updateDraft(itemId: string, column: string, draft: string | string[]) {
    const current = editing()
    if (!current || current.itemId !== itemId || current.column !== column) return
    setEditing({ ...current, draft })
  }

  async function commitEdit(item: Item, column: string, field?: Field) {
    const current = editing()
    if (!current || current.itemId !== item.id || current.column !== column || committing) return
    committing = true
    const draft = current.draft
    const baseVersion = current.version
    setCellError(null)
    try {
      let saved: Item
      if (column === "title") {
        const title = String(draft).trim()
        if (!title) throw new Error("标题不能为空")
        saved = await api.updateItem(props.project.id, item.id, { title }, baseVersion)
      } else if (field) {
        let value: unknown
        if (field.type === "MultiSelect" || field.type === "User") {
          const ids = Array.isArray(draft) ? draft : []
          value = ids.length ? ids : undefined
        } else if (field.type === "Boolean") {
          value = draft === "" ? undefined : draft === "true"
        } else if (field.type === "SingleSelect") {
          value = draft === "" ? undefined : String(draft)
        } else if (field.type === "Number") {
          const text = String(draft).trim()
          if (text === "") value = undefined
          else {
            const parsed = Number(text)
            if (!Number.isFinite(parsed)) throw new Error("请输入有效数字")
            value = parsed
          }
        } else if (field.type === "Date") {
          value = String(draft).trim() === "" ? undefined : String(draft).trim()
        } else {
          value = String(draft)
        }
        saved = await api.setFieldValue(props.project.id, item.id, field.id, value, baseVersion)
      } else {
        setEditing(null)
        return
      }
      setEditing(null)
      pendingFocus = { itemId: item.id, column }
      await props.onItemChanged(saved)
      queueMicrotask(() => focusCell(item.id, column))
    } catch (e) {
      let message = e instanceof ApiError ? errorMessage(e)
        : e instanceof Error ? e.message : errorMessage(e)
      if (e instanceof ApiError && e.status === 412 && e.detail) {
        const current = e.detail as Item
        const currentValue = column === "title"
          ? current.title
          : field ? displayFieldValue(field, fieldValue(current, field.id), props.members) : ""
        message = `${message} 当前值：${currentValue}`
      }
      setCellError({ itemId: item.id, column, message })
    } finally { committing = false }
  }

  function onEditorKeyDown(e: KeyboardEvent, item: Item, column: string, field?: Field) {
    if (e.key === "Enter") {
      e.preventDefault(); e.stopPropagation()
      void commitEdit(item, column, field)
    } else if (e.key === "Escape") {
      e.preventDefault(); e.stopPropagation()
      cancelEdit(item, column)
    }
  }

  async function addItem(e: SubmitEvent) {
    e.preventDefault()
    if (addingGuard) return
    const title = addInput?.value.trim() ?? ""
    if (!title) return
    addingGuard = true
    setAdding(true); setAddError("")
    try {
      await props.onCreateItem(title)
      if (addInput) addInput.value = ""
      addInput?.focus()
    } catch (err) {
      const message = errorMessage(err)
      setAddError(message)
      props.onError(message)
    } finally {
      addingGuard = false
      setAdding(false)
    }
  }

  function editor(item: Item, column: string, field?: Field) {
    const draft = () => {
      const current = editing()
      return current && current.itemId === item.id && current.column === column ? current.draft : ""
    }
    const label = column === "title" ? `编辑标题 ${item.title}` : `编辑 ${item.title} 的 ${field?.name}`
    const keyDown = (e: KeyboardEvent) => onEditorKeyDown(e, item, column, field)
    if (!field || column === "title") {
      return <input class="cell-editor" aria-label={label} value={String(draft())}
        ref={el => queueMicrotask(() => { el.focus(); el.select() })}
        onInput={e => updateDraft(item.id, column, e.currentTarget.value)}
        onKeyDown={keyDown} />
    }
    if (field.type === "SingleSelect") {
      return <select class="cell-editor" aria-label={label} value={String(draft())}
        ref={el => queueMicrotask(() => el.focus())}
        onChange={e => updateDraft(item.id, column, e.currentTarget.value)}
        onKeyDown={keyDown}>
        {field.key !== "status" && <option value="">未设置</option>}
        {field.choices.map(c => <option value={c.id}>{c.name}</option>)}
      </select>
    }
    if (field.type === "Boolean") {
      return <select class="cell-editor" aria-label={label} value={String(draft())}
        ref={el => queueMicrotask(() => el.focus())}
        onChange={e => updateDraft(item.id, column, e.currentTarget.value)}
        onKeyDown={keyDown}>
        <option value="">未设置</option>
        <option value="true">是</option>
        <option value="false">否</option>
      </select>
    }
    if (field.type === "MultiSelect" || field.type === "User") {
      const selected = () => Array.isArray(draft()) ? draft() as string[] : []
      const options = field.type === "User"
        ? props.members.map(m => ({ id: m.userId, name: m.displayName || m.username }))
        : field.choices.map(c => ({ id: c.id, name: c.name }))
      return <div class="multi-editor" tabindex="0" aria-label={label}
        ref={el => queueMicrotask(() => el.focus())} onKeyDown={keyDown}>
        {options.map(c => <label class="check">
          <input type="checkbox" checked={selected().includes(c.id)}
            onChange={e => {
              const next = e.currentTarget.checked
                ? [...new Set([...selected(), c.id])]
                : selected().filter(id => id !== c.id)
              updateDraft(item.id, column, next)
            }} />
          <span>{c.name}</span>
        </label>)}
      </div>
    }
    return <input class="cell-editor" aria-label={label} value={String(draft())}
      type="text" inputmode={field.type === "Number" ? "decimal" : undefined}
      placeholder={field.type === "Date" ? "yyyy-MM-dd" : field.type === "URL" ? "https://" : undefined}
      ref={el => queueMicrotask(() => { el.focus(); el.select() })}
      onInput={e => updateDraft(item.id, column, e.currentTarget.value)}
      onKeyDown={keyDown} />
  }

  return <div class="table-view">
    <form class="quick-add-form" onSubmit={e => void addItem(e)}>
      <label class="quick-add">
        {createElement(Plus)}
        <input ref={addInput} aria-label="快速添加工作项" placeholder="输入标题按 Enter 添加"
          maxlength="200" disabled={adding()} />
      </label>
      <button type="submit" class="btn btn-primary" aria-label="添加工作项" disabled={adding()}>添加</button>
      <Show when={addError()}><span class="inline-error" role="alert">{addError()}</span></Show>
    </form>

    <Show when={props.items.length > 0} fallback={
      <Show when={!props.loading}>
        <div class="empty-state">
          <p>{props.hasActiveFilter() ? "没有匹配的工作项。" : "还没有工作项，先添加第一条。"}</p>
          <Show when={props.hasActiveFilter()}>
            <button type="button" class="btn" onClick={() => props.onReset()}>重置筛选</button>
          </Show>
        </div>
      </Show>
    }>
      <div class="table-scroll" ref={tableRef}>
        <table class="data-table">
          <colgroup>
            <col style={{ width: "280px" }} />
            {visibleColumns().map(column => <col style={{ width: `${column.width}px` }} />)}
            <col style={{ width: "88px" }} />
          </colgroup>
          <thead>
            <tr>
              <th>工作项</th>
              {visibleColumns().map(column => {
                const field = () => props.project.fields.find(f => f.id === column.fieldId)!
                return <th>{field().name}</th>
              })}
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {props.items.map(item => <tr data-item-id={item.id}>
              <td data-cell={`${item.id}:title`}>
                <Show when={editing()?.itemId === item.id && editing()?.column === "title"}
                  fallback={<div class="title-cell">
                    <span class="item-number">#{item.number}</span>
                    <button type="button" class="title-button"
                      onClick={e => props.onOpenDetail(item, e.currentTarget)}>{item.title}</button>
                    <button type="button" class="icon-btn" aria-label={`编辑标题 ${item.title}`}
                      title="编辑标题" onClick={() => startEdit(item, "title")}>{createElement(Pencil)}</button>
                  </div>}>
                  {editor(item, "title")}
                </Show>
                <Show when={cellError()?.itemId === item.id && cellError()?.column === "title"}>
                  <span class="cell-error" role="alert">{cellError()!.message}</span>
                </Show>
              </td>
              {visibleColumns().map(column => {
                const field = () => props.project.fields.find(f => f.id === column.fieldId)!
                const value = () => fieldValue(item, column.fieldId)
                return <td data-cell={`${item.id}:${column.fieldId}`}>
                  <Show when={editing()?.itemId === item.id && editing()?.column === column.fieldId}
                    fallback={<button type="button" class="cell-value"
                      aria-label={`编辑 ${item.title} 的 ${field().name}`}
                      onClick={() => startEdit(item, column.fieldId, field())}>
                      {displayFieldValue(field(), value(), props.members)}
                    </button>}>
                    {editor(item, column.fieldId, field())}
                  </Show>
                  <Show when={cellError()?.itemId === item.id && cellError()?.column === column.fieldId}>
                    <span class="cell-error" role="alert">{cellError()!.message}</span>
                  </Show>
                </td>
              })}
              <td>
                <button type="button" class="icon-btn" aria-label={`打开 ${item.title} 详情`}
                  title="打开详情" onClick={e => props.onOpenDetail(item, e.currentTarget)}>
                  {createElement(Eye)}
                </button>
              </td>
            </tr>)}
          </tbody>
        </table>
      </div>
      <Show when={props.hasMore}>
        <div class="load-more-wrap">
          <button type="button" class="btn" onClick={() => props.onLoadMore()}>
            加载更多（{props.items.length}/{props.total}）
          </button>
        </div>
      </Show>
    </Show>
  </div>
}
