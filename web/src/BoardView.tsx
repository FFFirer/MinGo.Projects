import { createSignal, Show } from "solid-js"
import { ArrowDown, ArrowUp, Eye, GripVertical, createElement } from "lucide"
import type { Item, Member, Project, QueryGroup, ViewConfig } from "./api"
import { displayFieldValue } from "./query"

export function BoardView(props: {
  project: Project
  config: ViewConfig
  members: Member[]
  groups: QueryGroup[]
  loading: boolean
  onOpenDetail: (item: Item, trigger: HTMLElement) => void
  onMove: (itemId: string, fieldId: string, choiceId: string | null, afterId: string | null, beforeId: string | null) => void
  onLoadMore: (choiceId: string | null) => void
  onReset: () => void
  hasActiveFilter: () => boolean
}) {
  const [draggingId, setDraggingId] = createSignal<string | null>(null)
  const groupField = () => props.project.fields.find(f => f.id === props.config.groupBy && f.type === "SingleSelect")
  const explicitSort = () => !!props.config.sortBy
  const manualHint = "显式排序下不可手动调整顺序"
  const choiceName = (group: QueryGroup) => {
    if (group.choiceId === null) return "未设置"
    return groupField()?.choices.find(c => c.id === group.choiceId)?.name ?? group.choiceId
  }
  const choiceColor = (group: QueryGroup) => group.choiceId === null ? null
    : groupField()?.choices.find(c => c.id === group.choiceId)?.color ?? null
  const totalCount = () => props.groups.reduce((sum, g) => sum + g.total, 0)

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
    const itemId = e.dataTransfer?.getData("text/plain") || draggingId()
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
    const itemId = e.dataTransfer?.getData("text/plain") || draggingId()
    const field = groupField()
    setDraggingId(null)
    if (!itemId || !field || itemId === target.id) return
    const without = group.items.filter(x => x.id !== itemId)
    const targetIndex = without.findIndex(x => x.id === target.id)
    if (targetIndex < 0) return
    const afterId = without[targetIndex - 1]?.id ?? null
    props.onMove(itemId, field.id, group.choiceId, afterId, target.id)
  }

  function cardFields(item: Item) {
    const groupId = props.config.groupBy
    return (props.config.cardFields ?? [])
      .filter(id => id !== groupId)
      .map(id => props.project.fields.find(f => f.id === id))
      .filter((f): f is NonNullable<typeof f> => !!f && !f.disabled)
      .map(field => ({ field, text: displayFieldValue(field, item.values.find(v => v.fieldId === field.id)?.value, props.members) }))
  }

  return <div class="board-view">
    <Show when={explicitSort()}>
      <p class="board-note" role="note">{manualHint}</p>
    </Show>
    <Show when={totalCount() > 0} fallback={
      <Show when={!props.loading}>
        <div class="empty-state">
          <p>{props.hasActiveFilter() ? "没有匹配的工作项。" : "还没有工作项。"}</p>
          <Show when={props.hasActiveFilter()}>
            <button type="button" class="btn" onClick={() => props.onReset()}>重置筛选</button>
          </Show>
        </div>
      </Show>
    }>
      <div class="board" role="list" aria-label="看板列">
        {props.groups.map(group => <section class="board-column" role="listitem" data-group={group.choiceId ?? "unset"}
          onDragOver={e => { if (!explicitSort()) e.preventDefault() }}
          onDrop={e => dropOnColumn(e, group)}>
          <header class="board-column-head">
            <span class="column-name">
              <Show when={choiceColor(group)}><i class="color-dot" style={{ background: choiceColor(group)! }} /></Show>
              {choiceName(group)}
            </span>
            <span class="board-count" aria-label={`${choiceName(group)} 共 ${group.total} 项`}>{group.total}</span>
          </header>
          <div class="board-cards">
            {group.items.map((item, index) => <article class="board-card" data-item-id={item.id}
              draggable={explicitSort() ? "false" : "true"}
              onDragStart={e => {
                if (explicitSort()) { e.preventDefault(); return }
                setDraggingId(item.id)
                e.dataTransfer?.setData("text/plain", item.id)
                if (e.dataTransfer) e.dataTransfer.effectAllowed = "move"
              }}
              onDragEnd={() => setDraggingId(null)}
              onDragOver={e => { if (!explicitSort()) e.preventDefault() }}
              onDrop={e => dropOnCard(e, group, item)}>
              <div class="board-card-head">
                <Show when={!explicitSort()}>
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
                  title={explicitSort() ? manualHint : "上移"}
                  disabled={explicitSort() || index === 0}
                  onClick={() => moveWithin(group, item, -1)}>{createElement(ArrowUp)}</button>
                <button type="button" class="icon-btn" aria-label={`${item.title} 下移`}
                  title={explicitSort() ? manualHint : "下移"}
                  disabled={explicitSort() || index === group.items.length - 1}
                  onClick={() => moveWithin(group, item, 1)}>{createElement(ArrowDown)}</button>
                <select aria-label={`移动 ${item.title} 到列`} disabled={explicitSort()}
                  value={group.choiceId ?? ""}
                  title={explicitSort() ? manualHint : "移动到列"}
                  onChange={e => {
                    const raw = e.currentTarget.value
                    const target = raw === "" ? null : raw
                    e.currentTarget.value = group.choiceId ?? ""
                    if (target !== group.choiceId) moveToColumn(item, target)
                  }}>
                  {props.groups.map(g => <option value={g.choiceId ?? ""}>{choiceName(g)}</option>)}
                </select>
              </div>
            </article>)}
          </div>
          <Show when={group.next}>
            <button type="button" class="btn load-more" aria-label={`${choiceName(group)} 加载更多`}
              onClick={() => props.onLoadMore(group.choiceId)}>
              加载更多（{group.items.length}/{group.total}）
            </button>
          </Show>
          <Show when={group.items.length === 0}>
            <p class="empty-column">暂无工作项</p>
          </Show>
        </section>)}
      </div>
    </Show>
  </div>
}
