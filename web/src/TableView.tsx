import { For, Show, createEffect, createSignal, onCleanup } from "solid-js"
import { MoreHorizontal, Pencil, Plus, createElement } from "lucide"
import { api, ApiError, errorMessage, type Field, type Item, type Member, type Project, type ViewConfig } from "./api"
import { displayFieldValue, fieldValue } from "./query"
import { Spinner, isImeEvent } from "./ui"
import { AnchoredMenu } from "./AnchoredMenu"

type Editing = { itemId: string; column: string; draft: string | string[]; version: number }
type CellError = { itemId: string; column: string; message: string; conflict?: boolean }

export function TableView(props: {
  canWrite: boolean
  canChangeLifecycle: boolean
  onToggleArchive: (item: Item) => Promise<void>
  canTrash: boolean
  onTrash: (item: Item) => Promise<void>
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
  onReloadData: () => void
  onError: (message: string) => void
  hasActiveFilter: () => boolean
  onDraftChange?: (dirty: boolean) => void
}) {
  const [editing, setEditing] = createSignal<Editing | null>(null)
  const [cellError, setCellError] = createSignal<CellError | null>(null)
  const [addTitle, setAddTitle] = createSignal("")
  const [addError, setAddError] = createSignal("")
  const [adding, setAdding] = createSignal(false)
  const [composingAdd, setComposingAdd] = createSignal(false)
  const [rowMenu, setRowMenu] = createSignal<string | null>(null)
  let addingGuard = false
  let committing = false
  let tableRef: HTMLDivElement | undefined
  let addInput: HTMLInputElement | undefined
  let pendingFocus: { itemId: string; column: string } | null = null
  let pendingOpen: { itemId: string; timer: number } | undefined
  let menuTrigger: HTMLElement | undefined

  createEffect(() => props.items, () => {
    scheduleFocus()
  })
  createEffect(() => editing() !== null, dirty => { props.onDraftChange?.(dirty) })
  onCleanup(() => {
    clearPendingOpen()
    props.onDraftChange?.(false)
  })

  const visibleColumns = () => (props.config.columns ?? []).filter(column => {
    if (!column.visible) return false
    const field = props.project.fields.find(f => f.id === column.fieldId)
    return !!field && !field.disabled
  })

  function columnOrder(): string[] {
    return ["title", ...visibleColumns().map(column => column.fieldId)]
  }

  function neighboringColumn(column: string, delta: number): string | null {
    const order = columnOrder()
    const index = order.indexOf(column)
    if (index < 0) return null
    const target = index + delta
    return target >= 0 && target < order.length ? order[target] : null
  }

  function cellSelector(itemId: string, column: string) {
    return `[data-cell="${itemId}:${column}"]`
  }

  function focusPending(): boolean {
    const target = pendingFocus
    if (!target || !tableRef) return false
    const cell = tableRef.querySelector<HTMLElement>(cellSelector(target.itemId, target.column))
    const control = cell?.querySelector<HTMLElement>("button, input, select, [tabindex]")
    if (!control || (control as HTMLButtonElement).disabled) return false
    pendingFocus = null
    control.focus()
    return true
  }

  function scheduleFocus(attempt = 0) {
    queueMicrotask(() => {
      if (focusPending()) return
      if (attempt < 3) window.setTimeout(() => scheduleFocus(attempt + 1), 60)
    })
  }

  function clearPendingOpen() {
    if (!pendingOpen) return
    window.clearTimeout(pendingOpen.timer)
    pendingOpen = undefined
  }

  function scheduleOpenDetail(item: Item, trigger: HTMLElement) {
    clearPendingOpen()
    const timer = window.setTimeout(() => {
      if (!pendingOpen || pendingOpen.itemId !== item.id) return
      pendingOpen = undefined
      props.onOpenDetail(item, trigger)
    }, 250)
    pendingOpen = { itemId: item.id, timer }
  }

  function openMenuItem(item: Item, trigger: HTMLElement) {
    clearPendingOpen()
    props.onOpenDetail(item, trigger)
  }

  function startEdit(item: Item, column: string, field?: Field) {
    if (!props.canWrite) return
    let draft: string | string[] = ""
    if (column === "title") draft = item.title
    else if (field) {
      const value = fieldValue(item, field.id)
      if (field.type === "MultiSelect" || field.type === "User") draft = Array.isArray(value) ? [...value as string[]] : []
      else if (field.type === "Boolean") draft = value === undefined ? "" : String(value)
      else draft = value === undefined ? "" : String(value)
    }
    setRowMenu(null)
    setCellError(null)
    setEditing({ itemId: item.id, column, draft, version: item.version })
  }

  function cancelEdit(item: Item, column: string) {
    clearPendingOpen()
    setEditing(null)
    setCellError(null)
    pendingFocus = { itemId: item.id, column }
    scheduleFocus()
  }

  function updateDraft(itemId: string, column: string, draft: string | string[]) {
    const current = editing()
    if (!current || current.itemId !== itemId || current.column !== column) return
    setEditing({ ...current, draft })
  }

  function conflictReload(item: Item, column: string) {
    setEditing(null)
    setCellError(null)
    pendingFocus = { itemId: item.id, column }
    props.onReloadData()
  }

  async function commitEdit(item: Item, column: string, field?: Field, focusColumn = column) {
    const current = editing()
    if (!current || current.itemId !== item.id || current.column !== column || committing) return
    const existingError = cellError()
    if (existingError?.conflict && existingError.itemId === item.id && existingError.column === column) return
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
      pendingFocus = { itemId: item.id, column: focusColumn }
      await props.onItemChanged(saved)
      scheduleFocus()
    } catch (e) {
      if (e instanceof ApiError && e.status === 412 && e.current) {
        setCellError({
          itemId: item.id, column, conflict: true,
          message: "工作项已被其他成员更新，本地草稿已保留；请复制草稿后重新加载最新内容。"
        })
      } else {
        let message = e instanceof ApiError ? errorMessage(e)
          : e instanceof Error ? e.message : errorMessage(e)
        setCellError({ itemId: item.id, column, message })
      }
    } finally { committing = false }
  }

  function onEditorKeyDown(e: KeyboardEvent, item: Item, column: string, field?: Field) {
    if (isImeEvent(e) && e.key === "Enter") return
    if (e.key === "Enter") {
      e.preventDefault(); e.stopPropagation()
      void commitEdit(item, column, field, column)
    } else if (e.key === "Escape") {
      e.preventDefault(); e.stopPropagation()
      cancelEdit(item, column)
    } else if (e.key === "Tab") {
      e.preventDefault(); e.stopPropagation()
      const next = neighboringColumn(column, e.shiftKey ? -1 : 1) ?? column
      pendingFocus = { itemId: item.id, column: next }
      void commitEdit(item, column, field, next)
    }
  }

  async function addItem(e: SubmitEvent) {
    e.preventDefault()
    if (addingGuard || composingAdd()) return
    const title = addTitle().trim()
    if (!title) return
    addingGuard = true
    setAdding(true); setAddError("")
    try {
      await props.onCreateItem(title)
      setAddTitle("")
      queueMicrotask(() => addInput?.focus())
    } catch (err) {
      const message = errorMessage(err)
      setAddError(message)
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
    <Show when={props.items.length > 0} fallback={
      <Show when={!props.loading} fallback={<div class="loading-panel"><Spinner label="加载工作项" /><p>正在加载工作项…</p></div>}>
        <div class="empty-state">
          <p>{props.hasActiveFilter() ? "没有匹配的工作项。" : "暂无工作项"}</p>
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
          </colgroup>
          <thead>
            <tr>
              <th>工作项</th>
              {visibleColumns().map(column => {
                const field = () => props.project.fields.find(f => f.id === column.fieldId)!
                return <th>{field().name}</th>
              })}
            </tr>
          </thead>
          <tbody>
            <For each={props.items} keyed={entry => entry.id}>{item => <tr data-item-id={item().id}>
              <td data-cell={`${item().id}:title`}>
                <Show when={editing()?.itemId === item().id && editing()?.column === "title"}
                  fallback={<div class="title-cell">
                    <span class="item-number">#{item().number}</span>
                    <button type="button" class="title-button" aria-label={`打开 ${item().title} 详情`}
                      onClick={e => {
                        const trigger = e.currentTarget
                        if (e.detail > 1) { clearPendingOpen(); return }
                        scheduleOpenDetail(item(), trigger)
                      }}
                      onDblClick={e => {
                        e.preventDefault(); clearPendingOpen()
                        if (props.canWrite) startEdit(item(), "title")
                      }}
                      onKeyDown={e => {
                        if (e.key === "F2" && props.canWrite) {
                          e.preventDefault(); e.stopPropagation(); startEdit(item(), "title")
                        }
                      }}>{item().title}</button>
                    <Show when={props.canWrite}>
                      <button type="button" class="icon-btn row-edit-btn" aria-label={`编辑标题 ${item().title}`}
                        title="编辑标题（F2）" onClick={() => startEdit(item(), "title")}>{createElement(Pencil)}</button>
                      <div class="row-menu-wrap">
                        <button type="button" class="icon-btn row-menu-btn" aria-label={`更多操作 ${item().title}`}
                          aria-haspopup="menu" aria-expanded={rowMenu() === item().id ? "true" : "false"}
                          title="更多操作" onClick={e => {
                            menuTrigger = e.currentTarget
                            setRowMenu(rowMenu() === item().id ? null : item().id)
                          }}>{createElement(MoreHorizontal)}</button>
                        <Show when={rowMenu() === item().id}>
                          <AnchoredMenu anchor={menuTrigger!} label={`${item().title} 操作菜单`}
                            onClose={() => setRowMenu(null)}>
                            <button type="button" class="menu-item" role="menuitem"
                              onClick={() => { setRowMenu(null); startEdit(item(), "title") }}>
                              {createElement(Pencil)}编辑标题
                            </button>
                            <button type="button" class="menu-item" role="menuitem"
                              onClick={() => {
                                const row = menuTrigger?.closest("tr")
                                const titleTrigger = row?.querySelector<HTMLElement>(".title-button")
                                setRowMenu(null)
                                openMenuItem(item(), titleTrigger ?? menuTrigger!)
                              }}>
                              打开详情
                            </button>
                            <Show when={props.canChangeLifecycle}>
                              <button type="button" class="menu-item" role="menuitem"
                                onClick={() => { setRowMenu(null); void props.onToggleArchive(item()) }}>
                                {item().isArchived ? "恢复工作项" : "归档工作项"}
                              </button>
                            </Show>
                            <Show when={props.canTrash && !item().parentId}>
                              <button type="button" class="menu-item" role="menuitem"
                                onClick={() => { setRowMenu(null); void props.onTrash(item()) }}>
                                移到回收站
                              </button>
                            </Show>
                          </AnchoredMenu>
                        </Show>
                      </div>
                    </Show>
                  </div>}>
                  {editor(item(), "title")}
                </Show>
                <Show when={cellError()?.itemId === item().id && cellError()?.column === "title"}>
                  <span class="cell-error" role="alert">{cellError()!.message}
                    <Show when={cellError()!.conflict}>
                      <button type="button" class="btn btn-small"
                        onClick={() => conflictReload(item(), "title")}>放弃草稿并重新加载</button>
                    </Show>
                  </span>
                </Show>
              </td>
              {visibleColumns().map(column => {
                const field = () => props.project.fields.find(f => f.id === column.fieldId)!
                const value = () => fieldValue(item(), column.fieldId)
                return <td data-cell={`${item().id}:${column.fieldId}`}>
                  <Show when={editing()?.itemId === item().id && editing()?.column === column.fieldId}
                    fallback={<button type="button" class="cell-value" disabled={!props.canWrite} data-kind={field().type}
                      aria-label={`编辑 ${item().title} 的 ${field().name}`}
                      title={props.canWrite ? `编辑（F2）` : undefined}
                      onClick={() => startEdit(item(), column.fieldId, field())}
                      onKeyDown={e => {
                        if (e.key === "F2" && props.canWrite) {
                          e.preventDefault(); e.stopPropagation(); startEdit(item(), column.fieldId, field())
                        }
                      }}>
                      <span>{displayFieldValue(field(), value(), props.members)}</span>
                    </button>}>
                    {editor(item(), column.fieldId, field())}
                  </Show>
                  <Show when={cellError()?.itemId === item().id && cellError()?.column === column.fieldId}>
                    <span class="cell-error" role="alert">{cellError()!.message}
                      <Show when={cellError()!.conflict}>
                        <button type="button" class="btn btn-small"
                          onClick={() => conflictReload(item(), column.fieldId)}>放弃草稿并重新加载</button>
                      </Show>
                    </span>
                  </Show>
                </td>
              })}
            </tr>}</For>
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
    <Show when={props.canWrite && !props.config.archived}>
      <form class="quick-add-form" onSubmit={e => void addItem(e)}>
        <div class="quick-add">
          <button class="icon-btn" type="submit" aria-label="添加工作项"
            disabled={adding() || !addTitle().trim()}>{createElement(Plus)}</button>
          <input ref={el => { addInput = el }} aria-label="快速添加工作项" placeholder="输入标题按 Enter 添加"
            maxlength="200" value={addTitle()} disabled={adding()}
            onInput={e => setAddTitle(e.currentTarget.value)}
            onCompositionStart={() => setComposingAdd(true)}
            onCompositionEnd={() => setComposingAdd(false)}
            onKeyDown={e => {
              if (e.key === "Enter" && (isImeEvent(e) || composingAdd())) {
                e.preventDefault(); e.stopPropagation()
              }
            }} />
          <Show when={adding()}><Spinner label="正在添加工作项" small /></Show>
        </div>
        <Show when={addError()}><span class="inline-error" role="alert">{addError()}</span></Show>
      </form>
    </Show>
  </div>
}
