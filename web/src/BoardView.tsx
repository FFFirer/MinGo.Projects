import { For, Show, createSignal } from "solid-js"
import { ArrowDown, ArrowUp, Eye, GripVertical, Plus, createElement } from "lucide"
import { errorMessage, type Field, type Item, type Member, type Project, type QueryGroup, type ViewConfig } from "./api"
import { displayFieldValue, fieldValue } from "./query"
import { Spinner, isImeEvent } from "./ui"

function dragItemId(e: DragEvent, fallback: string | null): string | null {
  return e.dataTransfer?.getData("text/plain") || fallback
}

function BoardColumn(props: {
  project: Project
  config: ViewConfig
  group: QueryGroup
  groups: QueryGroup[]
  groupField?: Field
  members: Member[]
  explicitSort: boolean
  canWrite: boolean
  draggingId: () => string | null
  onDraggingChange: (id: string | null) => void
  onOpenDetail: (item: Item, trigger: HTMLElement) => void
  onMoveWithin: (group: QueryGroup, item: Item, delta: number) => void
  onMoveToColumn: (item: Item, choiceId: string | null) => void
  onDropOnColumn: (event: DragEvent, group: QueryGroup) => void
  onDropOnCard: (event: DragEvent, group: QueryGroup, target: Item) => void
  onLoadMore: (choiceId: string | null) => void
  onCreateItem: (title: string, fieldId: string, choiceId: string | null) => Promise<void>
}) {
  const [menuOpen, setMenuOpen] = createSignal(false)
  const [addTitle, setAddTitle] = createSignal("")
  const [adding, setAdding] = createSignal(false)
  const [addError, setAddError] = createSignal("")
  const [composing, setComposing] = createSignal(false)
  let addInput: HTMLInputElement | undefined
  let menuTrigger: HTMLButtonElement | undefined
  let addingGuard = false

  const choiceName = () => {
    if (props.group.choiceId === null) return "未设置"
    return props.groupField?.choices.find(c => c.id === props.group.choiceId)?.name ?? "未设置"
  }
  const groupName = (group: QueryGroup) => {
    if (group.choiceId === null) return "未设置"
    return props.groupField?.choices.find(c => c.id === group.choiceId)?.name ?? group.choiceId
  }
  const choiceColor = () => props.group.choiceId === null ? null
    : props.groupField?.choices.find(c => c.id === props.group.choiceId)?.color ?? null
  const manualHint = "显式排序下不可手动调整顺序"

  function closeMenu(restore = true) {
    setMenuOpen(false)
    if (restore) queueMicrotask(() => menuTrigger?.focus())
  }

  function focusQuickAdd() {
    closeMenu(false)
    if (!props.canWrite || props.config.archived) return
    queueMicrotask(() => addInput?.focus())
  }

  async function addItem(e: SubmitEvent) {
    e.preventDefault()
    if (addingGuard || composing()) return
    const title = addTitle().trim()
    if (!title) return
    const field = props.groupField
    if (!field) return
    addingGuard = true; setAdding(true); setAddError("")
    try {
      await props.onCreateItem(title, field.id, props.group.choiceId)
      setAddTitle("")
      queueMicrotask(() => addInput?.focus())
    } catch (err) {
      setAddError(errorMessage(err))
    } finally {
      addingGuard = false; setAdding(false)
    }
  }

  function cardFields(item: Item) {
    const groupId = props.config.groupBy
    return (props.config.cardFields ?? [])
      .filter(id => id !== groupId)
      .map(id => props.project.fields.find(f => f.id === id))
      .filter((f): f is NonNullable<typeof f> => !!f && !f.disabled)
      .map(field => ({ field, text: displayFieldValue(field, fieldValue(item, field.id), props.members) }))
  }

  return <section class="board-column" role="listitem" data-group={props.group.choiceId ?? "unset"}
    onDragOver={e => { if (!props.explicitSort) e.preventDefault() }}
    onDrop={e => props.onDropOnColumn(e, props.group)}>
    <header class="board-column-head">
      <span class="column-name">
        <i class={["color-dot", { unset: props.group.choiceId === null }]}
          style={choiceColor() ? { background: choiceColor()! } : undefined} aria-hidden="true" />
        <span class="column-title">{choiceName()}</span>
      </span>
      <span class="column-head-actions">
        <span class="board-count" aria-label={`${choiceName()} 共 ${props.group.total} 项`}>{props.group.total}</span>
        <div class="column-menu-wrap" onKeyDown={e => {
          if (e.key === "Escape" && menuOpen()) { e.preventDefault(); e.stopPropagation(); closeMenu() }
        }}>
          <button ref={el => { menuTrigger = el }} type="button" class="icon-btn column-menu-btn"
            aria-label={`列菜单 ${choiceName()}`} aria-haspopup="menu"
            aria-expanded={menuOpen() ? "true" : "false"} title="列菜单"
            onClick={() => setMenuOpen(v => !v)}>{createElement(GripVertical)}</button>
          <Show when={menuOpen()}>
            <div class="popover column-menu" aria-label={`列菜单 ${choiceName()}`}>
              <button type="button" class="menu-item"
                disabled={!props.canWrite || !!props.config.archived}
                onClick={focusQuickAdd}>{createElement(Plus)}在此列新建工作项</button>
              <button type="button" class="menu-item"
                disabled={!props.group.next}
                onClick={() => { closeMenu(); props.onLoadMore(props.group.choiceId) }}>
                加载更多
              </button>
              <button type="button" class="icon-btn close-popover" aria-label="关闭列菜单"
                onClick={() => closeMenu()}>×</button>
            </div>
          </Show>
        </div>
      </span>
    </header>
    <div class="board-cards">
      {props.group.items.map((item, index) => <article class="board-card" data-item-id={item.id}
        draggable={props.explicitSort ? "false" : "true"}
        onDragStart={e => {
          if (props.explicitSort) { e.preventDefault(); return }
          props.onDraggingChange(item.id)
          e.dataTransfer?.setData("text/plain", item.id)
          if (e.dataTransfer) e.dataTransfer.effectAllowed = "move"
        }}
        onDragEnd={() => props.onDraggingChange(null)}
        onDragOver={e => { if (!props.explicitSort) e.preventDefault() }}
        onDrop={e => props.onDropOnCard(e, props.group, item)}>
        <div class="board-card-head">
          <Show when={!props.explicitSort}>
            <span class="drag-handle" aria-hidden="true">{createElement(GripVertical)}</span>
          </Show>
          <button type="button" class="title-button"
            onClick={e => props.onOpenDetail(item, e.currentTarget)}>{item.title}</button>
          <button type="button" class="icon-btn" aria-label={`打开 ${item.title} 详情`}
            title="打开详情" onClick={e => props.onOpenDetail(item, e.currentTarget)}>{createElement(Eye)}</button>
        </div>
        <Show when={cardFields(item).length > 0}>
          <div class="card-values">
            {cardFields(item).map(entry => <span class="chip" title={entry.field.name}>{entry.text}</span>)}
          </div>
        </Show>
        <div class="card-controls">
          <button type="button" class="icon-btn" aria-label={`${item.title} 上移`}
            title={props.explicitSort ? manualHint : "上移（F2 可用列菜单整理）"}
            disabled={props.explicitSort || index === 0}
            onClick={() => props.onMoveWithin(props.group, item, -1)}>{createElement(ArrowUp)}</button>
          <button type="button" class="icon-btn" aria-label={`${item.title} 下移`}
            title={props.explicitSort ? manualHint : "下移"}
            disabled={props.explicitSort || index === props.group.items.length - 1}
            onClick={() => props.onMoveWithin(props.group, item, 1)}>{createElement(ArrowDown)}</button>
          <select aria-label={`移动 ${item.title} 到列`} disabled={props.explicitSort}
            value={props.group.choiceId ?? ""}
            title={props.explicitSort ? manualHint : "移动到列"}
            onChange={e => {
              const raw = e.currentTarget.value
              const target = raw === "" ? null : raw
              e.currentTarget.value = props.group.choiceId ?? ""
              if (target !== props.group.choiceId) props.onMoveToColumn(item, target)
            }}>
            {props.groups.map(g => <option value={g.choiceId ?? ""}>{groupName(g)}</option>)}
          </select>
        </div>
      </article>)}
    </div>
    <Show when={props.group.next}>
      <button type="button" class="btn load-more" aria-label={`${choiceName()} 加载更多`}
        onClick={() => props.onLoadMore(props.group.choiceId)}>
        加载更多（{props.group.items.length}/{props.group.total}）
      </button>
    </Show>
    <Show when={props.group.items.length === 0}>
      <p class="empty-column">暂无工作项</p>
    </Show>
    <Show when={props.canWrite && !props.config.archived}>
      <form class="column-quick-add" onSubmit={e => void addItem(e)}>
        <input ref={el => { addInput = el }} aria-label={`在 ${choiceName()} 列快速添加工作项`}
          placeholder="快速添加标题" maxlength="200" value={addTitle()} disabled={adding()}
          onInput={e => setAddTitle(e.currentTarget.value)}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          onKeyDown={e => {
            if (e.key === "Enter" && (isImeEvent(e) || composing())) {
              e.preventDefault(); e.stopPropagation()
            }
          }} />
        <button type="submit" class="icon-btn" aria-label={`添加工作项到 ${choiceName()}`}
          disabled={adding() || !addTitle().trim()}>{createElement(Plus)}</button>
        <Show when={adding()}><Spinner label="正在添加" small /></Show>
      </form>
      <Show when={addError()}><span class="inline-error" role="alert">{addError()}</span></Show>
    </Show>
  </section>
}

export function BoardView(props: {
  project: Project
  config: ViewConfig
  members: Member[]
  groups: QueryGroup[]
  loading: boolean
  canWrite: boolean
  onOpenDetail: (item: Item, trigger: HTMLElement) => void
  onMove: (itemId: string, fieldId: string, choiceId: string | null, afterId: string | null, beforeId: string | null) => void
  onLoadMore: (choiceId: string | null) => void
  onCreateItem: (title: string, fieldId: string, choiceId: string | null) => Promise<void>
  onReset: () => void
  hasActiveFilter: () => boolean
}) {
  const [draggingId, setDraggingId] = createSignal<string | null>(null)
  const groupField = () => props.project.fields.find(f => f.id === props.config.groupBy && f.type === "SingleSelect")
  const explicitSort = () => !!props.config.sortBy
  const manualHint = "显式排序下不可手动调整顺序"
  const totalCount = () => props.groups.reduce((sum, group) => sum + group.total, 0)
  const choiceName = (group: QueryGroup) => {
    if (group.choiceId === null) return "未设置"
    return groupField()?.choices.find(c => c.id === group.choiceId)?.name ?? group.choiceId
  }

  function moveWithin(group: QueryGroup, item: Item, delta: number) {
    if (explicitSort()) return
    const index = group.items.findIndex(x => x.id === item.id)
    if (index < 0) return
    const targetIndex = index + delta
    if (targetIndex < 0 || targetIndex > group.items.length - 1) return
    const without = group.items.filter(x => x.id !== item.id)
    const afterId = without[targetIndex - 1]?.id ?? null
    const beforeId = without[targetIndex]?.id ?? null
    const field = groupField()
    if (!field) return
    props.onMove(item.id, field.id, group.choiceId, afterId, beforeId)
  }

  function moveToColumn(item: Item, choiceId: string | null) {
    if (explicitSort()) return
    const field = groupField()
    if (!field) return
    props.onMove(item.id, field.id, choiceId, null, null)
  }

  function dropOnColumn(e: DragEvent, group: QueryGroup) {
    if (explicitSort()) return
    e.preventDefault(); e.stopPropagation()
    const itemId = dragItemId(e, draggingId())
    const field = groupField()
    setDraggingId(null)
    if (!itemId || !field) return
    const without = group.items.filter(x => x.id !== itemId)
    const afterId = without[without.length - 1]?.id ?? null
    props.onMove(itemId, field.id, group.choiceId, afterId, null)
  }

  function dropOnCard(e: DragEvent, group: QueryGroup, target: Item) {
    if (explicitSort()) return
    e.preventDefault(); e.stopPropagation()
    const itemId = dragItemId(e, draggingId())
    const field = groupField()
    setDraggingId(null)
    if (!itemId || !field || itemId === target.id) return
    const without = group.items.filter(x => x.id !== itemId)
    const targetIndex = without.findIndex(x => x.id === target.id)
    if (targetIndex < 0) return
    const afterId = without[targetIndex - 1]?.id ?? null
    props.onMove(itemId, field.id, group.choiceId, afterId, target.id)
  }

  return <div class="board-view">
    <Show when={explicitSort()}>
      <p class="board-note" role="note">{manualHint}</p>
    </Show>
    <Show when={totalCount() === 0 && !props.loading}>
      <div class="board-empty-note" role="status">
        <span>{props.hasActiveFilter() ? "没有匹配的工作项。" : "还没有工作项。"}</span>
        <Show when={props.hasActiveFilter()}>
          <button type="button" class="btn btn-small" onClick={() => props.onReset()}>重置筛选</button>
        </Show>
      </div>
    </Show>
    <Show when={props.groups.length > 0} fallback={
      <Show when={props.loading} fallback={<div class="empty-state"><p>看板暂无可显示的分组。</p></div>}>
        <div class="loading-panel"><Spinner label="加载看板" /><p>正在加载看板…</p></div>
      </Show>
    }>
      <div class="board" role="list" aria-label="看板列">
        <For each={props.groups} keyed={false}>{group => <BoardColumn
          project={props.project}
          config={props.config}
          group={group()}
          groups={props.groups}
          groupField={groupField()}
          members={props.members}
          explicitSort={explicitSort()}
          canWrite={props.canWrite}
          draggingId={draggingId}
          onDraggingChange={setDraggingId}
          onOpenDetail={props.onOpenDetail}
          onMoveWithin={moveWithin}
          onMoveToColumn={moveToColumn}
          onDropOnColumn={dropOnColumn}
          onDropOnCard={dropOnCard}
          onLoadMore={props.onLoadMore}
          onCreateItem={props.onCreateItem} />}</For>
      </div>
    </Show>
  </div>
}
