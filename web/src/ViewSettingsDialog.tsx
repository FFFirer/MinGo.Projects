import { For, Show } from "solid-js"
import { ArrowDown, ArrowUp, Eye, EyeOff, X, createElement } from "lucide"
import type { ColumnConfig, Project, ViewConfig } from "./api"

export function ViewSettingsDialog(props: {
  project: Project
  config: ViewConfig
  onChange: (config: ViewConfig) => void
  onClose: () => void
}) {
  const columns = () => props.config.columns ?? []
  const fieldName = (fieldId: string) => props.project.fields.find(f => f.id === fieldId)?.name ?? "未知字段"
  const updateColumns = (next: ColumnConfig[]) => props.onChange({ ...props.config, columns: next })
  const updateColumn = (index: number, patch: Partial<ColumnConfig>) => {
    const next = [...columns()]
    next[index] = { ...next[index], ...patch }
    updateColumns(next)
  }
  const moveColumn = (index: number, delta: number) => {
    const target = index + delta
    if (target < 0 || target >= columns().length) return
    const next = [...columns()]
    const [item] = next.splice(index, 1)
    next.splice(target, 0, item)
    updateColumns(next)
  }
  const resetColumns = () => {
    updateColumns(props.project.fields.filter(f => !f.disabled)
      .sort((a, b) => a.position - b.position)
      .map(f => ({ fieldId: f.id, width: f.key === "status" ? 180 : 160, visible: true })))
  }
  const toggleCard = (fieldId: string) => {
    const current = props.config.cardFields ?? []
    props.onChange({
      ...props.config,
      cardFields: current.includes(fieldId) ? current.filter(id => id !== fieldId) : [...current, fieldId]
    })
  }

  return <div class="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) props.onClose() }}>
    <section class="modal-panel narrow" role="dialog" aria-modal="true" aria-label="列与卡片设置"
      onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); props.onClose() } }}>
      <header class="modal-head">
        <h2>列与卡片设置</h2>
        <button type="button" class="icon-btn" aria-label="关闭列设置" onClick={() => props.onClose()}>
          {createElement(X)}
        </button>
      </header>
      <div class="settings-scroll">
        <section class="settings-section">
          <div class="section-head">
            <h3>表格列</h3>
            <button type="button" onClick={resetColumns}>恢复全部字段列</button>
          </div>
          <div class="column-list">
            <For each={columns()}>{(column, index) => <div class="column-row">
              <button type="button" class="icon-btn"
                aria-label={`${column.visible ? "隐藏" : "显示"}列 ${fieldName(column.fieldId)}`}
                title={column.visible ? "隐藏列" : "显示列"}
                onClick={() => updateColumn(index(), { visible: !column.visible })}>
                {createElement(column.visible ? Eye : EyeOff)}
              </button>
              <span class="grow">{fieldName(column.fieldId)}</span>
              <label class="width-field">宽度
                <input type="number" min="40" max="1200" aria-label={`列宽 ${fieldName(column.fieldId)}`}
                  value={column.width} onChange={e => {
                    const width = Number(e.currentTarget.value)
                    updateColumn(index(), { width: Number.isFinite(width) ? Math.min(1200, Math.max(40, width)) : 160 })
                  }} />
              </label>
              <button type="button" class="icon-btn" aria-label={`上移列 ${fieldName(column.fieldId)}`}
                disabled={index() === 0} onClick={() => moveColumn(index(), -1)}>{createElement(ArrowUp)}</button>
              <button type="button" class="icon-btn" aria-label={`下移列 ${fieldName(column.fieldId)}`}
                disabled={index() === columns().length - 1} onClick={() => moveColumn(index(), 1)}>{createElement(ArrowDown)}</button>
            </div>}</For>
          </div>
        </section>
        <Show when={props.config.layout === "board"}>
          <section class="settings-section">
            <h3>卡片展示字段</h3>
            <div class="check-grid">
              {props.project.fields.filter(f => !f.disabled && f.key !== "status").map(f =>
                <label class="check">
                  <input type="checkbox" aria-label={`卡片显示 ${f.name}`}
                    checked={(props.config.cardFields ?? []).includes(f.id)}
                    onChange={() => toggleCard(f.id)} />
                  <span>{f.name}</span>
                </label>)}
            </div>
          </section>
        </Show>
        <p class="hint">修改先写入视图草稿，点击工具栏“保存视图”后持久化。</p>
      </div>
    </section>
  </div>
}
