import { For, Show, createMemo, createSignal } from "solid-js"
import { api, errorMessage, type Item, type Project, type ViewConfig } from "./api"
import {
  fieldValue, timelineDateFields, timelinePlacement, timelineRange, type TimelinePlacement
} from "./query"
import { Spinner, notify } from "./ui"

type ValidRow = { item: Item; placement: Extract<TimelinePlacement, { kind: "valid" }> }
type ExceptionRow = { item: Item; placement: Exclude<TimelinePlacement, { kind: "valid" }> }

function dateText(value: unknown): string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : ""
}

export function TimelineView(props: {
  project: Project
  config: ViewConfig
  items: Item[]
  total: number
  hasMore: boolean
  loading: boolean
  canWrite: boolean
  hasActiveFilter: () => boolean
  onOpenDetail: (item: Item, trigger: HTMLElement) => void
  onItemChanged: (item: Item) => Promise<void> | void
  onLoadMore: () => void
  onReset: () => void
  onError: (message: string) => void
  onConfigChange: (config: ViewConfig, queryChanged: boolean) => void
}) {
  const [savingId, setSavingId] = createSignal<string | null>(null)
  const dateFields = () => timelineDateFields(props.project)
  const startField = () => props.project.fields.find(f => f.id === props.config.startFieldId)
  const endField = () => props.project.fields.find(f => f.id === props.config.endFieldId)
  const mapped = () => !!startField() && !!endField() &&
    startField()!.type === "Date" && endField()!.type === "Date" &&
    !startField()!.disabled && !endField()!.disabled
  const sameField = () => !!props.config.startFieldId && props.config.startFieldId === props.config.endFieldId

  const analyzed = createMemo(() => props.items.map(item => {
    if (!mapped()) return { item, placement: { kind: "missing" } as TimelinePlacement }
    return {
      item,
      placement: timelinePlacement(
        fieldValue(item, startField()!.id),
        fieldValue(item, endField()!.id)
      )
    }
  }))
  const valid = (): ValidRow[] => analyzed().flatMap(row =>
    row.placement.kind === "valid" ? [{ item: row.item, placement: row.placement }] : [])
  const missing = (): ExceptionRow[] => analyzed().flatMap(row =>
    row.placement.kind === "missing" ? [{ item: row.item, placement: row.placement }] : [])
  const reversed = (): ExceptionRow[] => analyzed().flatMap(row =>
    row.placement.kind === "reversed" ? [{ item: row.item, placement: row.placement }] : [])
  const range = () => timelineRange(analyzed().map(row => row.placement))
  const dayCount = () => Math.max(1, range().days.length)

  function setMapping(key: "startFieldId" | "endFieldId", value: string) {
    props.onConfigChange({ ...props.config, [key]: value || null }, false)
  }

  async function saveDate(item: Item, fieldId: string, value: string) {
    if (!props.canWrite || savingId() === item.id) return
    setSavingId(item.id)
    try {
      const saved = await api.setFieldValue(props.project.id, item.id, fieldId,
        value ? value : undefined, item.version)
      await props.onItemChanged(saved)
      notify("日期已更新")
    } catch (error) {
      props.onError(errorMessage(error))
    } finally {
      setSavingId(null)
    }
  }

  function dateEditors(item: Item) {
    if (!mapped()) return <span class="hint">请选择起止日期字段后编辑日期。</span>
    const start = startField()!
    const end = endField()!
    const disabled = () => !props.canWrite || savingId() === item.id
    return <div class="timeline-dates">
      <label class="timeline-date-label">
        <span>{sameField() ? "日期" : "开始"}</span>
        <input type="date"
          aria-label={sameField() ? `日期 ${item.title}` : `开始日期 ${item.title}`}
          value={dateText(fieldValue(item, start.id))}
          disabled={disabled()}
          onChange={e => void saveDate(item, start.id, e.currentTarget.value)} />
      </label>
      <Show when={!sameField()}>
        <label class="timeline-date-label">
          <span>结束</span>
          <input type="date"
            aria-label={`结束日期 ${item.title}`}
            value={dateText(fieldValue(item, end.id))}
            disabled={disabled()}
            onChange={e => void saveDate(item, end.id, e.currentTarget.value)} />
        </label>
      </Show>
      <Show when={savingId() === item.id}><Spinner label="正在保存日期" small /></Show>
    </div>
  }

  function fieldOptions() {
    return <>
      <option value="">未选择</option>
      {dateFields().map(field => <option value={field.id}>{field.name}</option>)}
    </>
  }

  function exceptionSection(kind: "missing" | "reversed", title: string, description: string,
    rows: () => ExceptionRow[]) {
    return <section class="timeline-exception" data-exception={kind} role="region" aria-label={title}>
      <header>
        <h3>{title}（{rows().length}）</h3>
        <span class="hint">{description}</span>
      </header>
      <Show when={rows().length > 0} fallback={<p class="hint">没有此类记录。</p>}>
        <div class="timeline-exception-list">
          <For each={rows()}>{row => <article class="timeline-exception-item" data-item-id={row.item.id}
            data-exception-kind={row.placement.kind}>
            <div class="timeline-exception-head">
              <button type="button" class="title-button" aria-label={`打开 ${row.item.title} 详情`}
                onClick={e => props.onOpenDetail(row.item, e.currentTarget)}>{row.item.title}</button>
              <Show when={row.placement.kind === "reversed"}>
                <span class="timeline-exception-range">
                  {(row.placement as Extract<TimelinePlacement, { kind: "reversed" }>).end}
                  {" < "}
                  {(row.placement as Extract<TimelinePlacement, { kind: "reversed" }>).start}
                </span>
              </Show>
            </div>
            {dateEditors(row.item)}
          </article>}</For>
        </div>
      </Show>
    </section>
  }

  return <div class="timeline-view">
    <section class="timeline-map" aria-label="日期字段映射">
      <div class="timeline-map-title">
        <strong>日期路线图</strong>
        <span class="hint">同一批统一查询结果按日历日投影，包含首尾日期；异常日期单独列出且不绘制时间条。</span>
      </div>
      <div class="timeline-map-controls">
        <label class="field-label">开始日期字段
          <select aria-label="开始日期字段" value={props.config.startFieldId ?? ""}
            onChange={e => setMapping("startFieldId", e.currentTarget.value)}>
            {fieldOptions()}
          </select>
        </label>
        <label class="field-label">结束日期字段
          <select aria-label="结束日期字段" value={props.config.endFieldId ?? ""}
            onChange={e => setMapping("endFieldId", e.currentTarget.value)}>
            {fieldOptions()}
          </select>
        </label>
        <Show when={props.loading}><Spinner label="加载中" small /></Show>
      </div>
    </section>
    <Show when={!mapped()}>
      <p class="timeline-map-warning" role="status">请选择开始日期和结束日期字段，以将统一查询结果投影到时间轴。</p>
    </Show>

    <Show when={props.items.length > 0 || props.loading} fallback={
      <div class="empty-state">
        <p>{props.hasActiveFilter() ? "没有匹配的工作项。" : "暂无工作项"}</p>
        <Show when={props.hasActiveFilter()}>
          <button type="button" class="btn" onClick={() => props.onReset()}>重置筛选</button>
        </Show>
      </div>
    }>
      <Show when={props.items.length > 0} fallback={
        <div class="loading-panel"><Spinner label="加载工作项" /><p>正在加载日期路线图…</p></div>
      }>
        <div class="timeline-scroll" role="region" aria-label="日期路线图时间轴">
          <div class="timeline-grid" style={{ "min-width": `${Math.max(620, 240 + dayCount() * 28)}px` }}>
            <div class="timeline-head">
              <div class="timeline-label-col">工作项</div>
              <div class="timeline-days-head"
                style={{ "grid-template-columns": `repeat(${dayCount()}, minmax(28px, 1fr))` }}>
                <For each={range().days}>{day =>
                  <span class="timeline-day" data-date={day.date}>{day.label}</span>}</For>
              </div>
            </div>
            <Show when={valid().length > 0}
              fallback={<p class="hint timeline-empty">没有日期完整且区间有效的工作项。</p>}>
              <div class="timeline-rows">
                <For each={valid()}>{row => <div class="timeline-row" data-item-id={row.item.id}>
                  <div class="timeline-row-label">
                    <button type="button" class="title-button" aria-label={`打开 ${row.item.title} 详情`}
                      onClick={e => props.onOpenDetail(row.item, e.currentTarget)}>{row.item.title}</button>
                    {dateEditors(row.item)}
                  </div>
                  <div class="timeline-track"
                    style={{ "grid-template-columns": `repeat(${dayCount()}, minmax(28px, 1fr))` }}>
                    <button type="button" class="timeline-bar" data-timeline-bar
                      data-item-id={row.item.id}
                      data-start={row.placement.start} data-end={row.placement.end}
                      data-days={row.placement.days}
                      style={{
                        "grid-column": `${Math.round((row.placement.startMs - range().minMs) / 86_400_000) + 1} / span ${row.placement.days}`
                      }}
                      aria-label={`${row.item.title}：${row.placement.start} 至 ${row.placement.end}，共 ${row.placement.days} 天`}
                      title={`${row.placement.start} 至 ${row.placement.end} · ${row.placement.days} 天`}
                      onClick={e => props.onOpenDetail(row.item, e.currentTarget)}>
                      <span class="timeline-bar-title">{row.item.title}</span>
                      <small>{row.placement.days} 天</small>
                    </button>
                  </div>
                </div>}</For>
              </div>
            </Show>
          </div>
        </div>

        <section class="timeline-exceptions" aria-label="日期异常">
          {exceptionSection("missing", "待补日期", "缺少开始或结束日期，不绘制时间条。", missing)}
          {exceptionSection("reversed", "区间错误", "结束日期早于开始日期，不绘制时间条。", reversed)}
        </section>

        <Show when={props.hasMore}>
          <div class="load-more-wrap">
            <button type="button" class="btn" onClick={() => props.onLoadMore()}>
              加载更多（{props.items.length}/{props.total}）
            </button>
          </div>
        </Show>
      </Show>
    </Show>
  </div>
}
