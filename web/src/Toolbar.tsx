import { createSignal, Show } from "solid-js"
import {
  ArrowUpDown, Columns3, Copy, Filter, Link, Pencil, Plus, RotateCcw, Save, Search,
  Settings, Share2, Table2, Trash2, X, createElement
} from "lucide"
import type { Project, SavedView, ViewConfig } from "./api"
import { FilterEditor } from "./FilterEditor"
import { newCondition } from "./query"

export function Toolbar(props: {
  project: Project
  views: SavedView[]
  currentView: SavedView
  config: ViewConfig
  dirty: boolean
  loading: boolean
  shareUrl: string
  onConfigChange: (config: ViewConfig, queryChanged: boolean) => void
  onSaveView: () => Promise<void>
  onReset: () => void
  onOpenSettings: () => void
  onOpenViewSettings: () => void
  onCreateView: (name: string) => Promise<void>
  onCopyView: () => Promise<void>
  onRenameView: (name: string) => Promise<void>
  onDeleteView: () => Promise<void>
}) {
  const [filterOpen, setFilterOpen] = createSignal(false)
  const [shareOpen, setShareOpen] = createSignal(false)
  const [menuOpen, setMenuOpen] = createSignal(false)
  const [newViewName, setNewViewName] = createSignal("")
  const [renameName, setRenameName] = createSignal("")
  const [copyMessage, setCopyMessage] = createSignal("")
  let shareInput: HTMLInputElement | undefined

  const fields = () => props.project.fields.filter(f => !f.disabled)
  const sortable = () => fields().filter(f => ["Text", "URL", "Number", "Date", "Boolean", "SingleSelect"].includes(f.type))
  const groupable = () => fields().filter(f => f.type === "SingleSelect")
  const viewPath = (viewId: string) => `/projects/${props.project.id}/views/${viewId}`

  function setConfig(patch: Partial<ViewConfig>, queryChanged = true) {
    props.onConfigChange({ ...props.config, ...patch }, queryChanged)
  }

  function toggleFilter() {
    if (!filterOpen() && !props.config.filter) {
      setConfig({ filter: { op: "and", children: [newCondition(fields())] } })
    }
    setFilterOpen(v => !v)
  }

  function clearFilter() {
    setConfig({ filter: null })
    setFilterOpen(false)
  }

  async function save() {
    await props.onSaveView()
  }

  async function copyView() {
    await props.onCopyView()
    setMenuOpen(false)
  }

  async function createView() {
    const name = newViewName().trim()
    if (!name) return
    await props.onCreateView(name)
    setNewViewName("")
    setMenuOpen(false)
  }

  async function renameView() {
    const name = renameName().trim()
    if (!name) return
    await props.onRenameView(name)
    setRenameName("")
    setMenuOpen(false)
  }

  async function deleteView() {
    await props.onDeleteView()
    setMenuOpen(false)
  }

  async function copyShareLink() {
    try {
      await navigator.clipboard.writeText(props.shareUrl)
      setCopyMessage("已复制")
    } catch {
      shareInput?.select()
      setCopyMessage("请手动复制链接")
    }
  }

  return <div class="toolbar-wrap">
    <div class="view-bar">
      <nav class="view-tabs" aria-label="视图标签">
        {props.views.map(view => <a href={viewPath(view.id)} class="view-tab"
          aria-current={view.id === props.currentView.id ? "page" : undefined}
          data-view-id={view.id}>{createElement(view.config.layout === "board" ? Columns3 : Table2)}{view.name}</a>)}
      </nav>
      <button type="button" class="icon-btn" aria-label="视图菜单" title="新建或管理视图"
        aria-expanded={menuOpen() ? "true" : "false"} onClick={() => {
          if (!menuOpen()) setRenameName(props.currentView.name)
          setMenuOpen(v => !v)
        }}>{createElement(Plus)}</button>
      <div class="view-actions">
        <Show when={props.dirty}>
          <span class="sr-only">未保存</span>
          <button type="button" class="btn btn-primary"
          onClick={() => void save()}>{createElement(Save)}保存视图</button>
          <button type="button" class="btn"
          onClick={() => props.onReset()}>{createElement(RotateCcw)}重置</button>
        </Show>
        <button type="button" class="btn" onClick={() => setShareOpen(v => !v)}
          aria-expanded={shareOpen() ? "true" : "false"}>{createElement(Share2)}分享</button>
        <button type="button" class="icon-btn" aria-label="项目设置" title="项目设置"
          onClick={() => props.onOpenSettings()}>{createElement(Settings)}</button>
        <button type="button" class="icon-btn" aria-label="列与卡片设置" title="列与卡片设置"
          onClick={() => props.onOpenViewSettings()}>{createElement(Columns3)}</button>
      </div>
    </div>

    <Show when={menuOpen()}>
      <div class="popover view-menu" role="menu" aria-label="视图操作">
        <div class="layout-switch" role="group" aria-label="布局">
          <button type="button" aria-label="表格布局" aria-pressed={props.config.layout === "table" ? "true" : "false"}
            onClick={() => setConfig({ layout: "table" }, true)}>{createElement(Table2)}表格</button>
          <button type="button" aria-label="看板布局" aria-pressed={props.config.layout === "board" ? "true" : "false"}
            onClick={() => setConfig({
                layout: "board",
                groupBy: props.config.groupBy || groupable()[0]?.id || null
            }, true)}>{createElement(Columns3)}看板</button>
        </div>
        <div class="popover-row">
          <input aria-label="新视图名称" placeholder="新视图名称" value={newViewName()}
            onInput={e => setNewViewName(e.currentTarget.value)} />
          <button type="button" onClick={() => void createView()}>{createElement(Plus)}另存为</button>
        </div>
        <div class="popover-row">
          <button type="button" onClick={() => void copyView()}>{createElement(Copy)}复制当前视图</button>
        </div>
        <div class="popover-row">
          <input aria-label="视图名称" value={renameName()}
            onInput={e => setRenameName(e.currentTarget.value)} />
          <button type="button" onClick={() => void renameView()}>{createElement(Pencil)}保存名称</button>
        </div>
        <div class="popover-row">
          <button type="button" class="danger" aria-label="删除视图"
            disabled={props.views.length <= 1}
            title={props.views.length <= 1 ? "至少保留一个视图" : "删除视图"}
            onClick={() => void deleteView()}>{createElement(Trash2)}删除视图</button>
        </div>
        <button type="button" class="icon-btn close-popover" aria-label="关闭视图菜单"
          onClick={() => setMenuOpen(false)}>{createElement(X)}</button>
      </div>
    </Show>

    <Show when={shareOpen()}>
      <div class="popover share-panel" aria-label="分享视图">
        <label class="share-label">分享链接（仅包含视图 ID 与已保存配置）
          <input ref={shareInput} readonly aria-label="分享链接" value={props.shareUrl}
            onFocus={e => e.currentTarget.select()} />
        </label>
        <button type="button" class="btn" onClick={() => void copyShareLink()}>
          {createElement(Link)}复制链接
        </button>
        <span class="hint">{copyMessage()}</span>
      </div>
    </Show>

    <div class="query-bar">
      <label class="search-box">{createElement(Search)}
        <input aria-label="搜索工作项" placeholder="搜索工作项" value={props.config.search ?? ""}
          onInput={e => setConfig({ search: e.currentTarget.value })} />
      </label>
      <button type="button" class="btn" aria-expanded={filterOpen() ? "true" : "false"}
        onClick={toggleFilter}>{createElement(Filter)}筛选</button>
      <select aria-label="排序字段" value={props.config.sortBy ?? ""}
        onChange={e => setConfig({ sortBy: e.currentTarget.value || null })}>
        <option value="">手动排序</option>
        {sortable().map(f => <option value={f.id}>按 {f.name}</option>)}
      </select>
      <Show when={props.config.sortBy}>
      <button type="button" class="btn" aria-label="切换排序方向"
        disabled={!props.config.sortBy}
        onClick={() => setConfig({ descending: !props.config.descending }, true)}>
        {createElement(ArrowUpDown)}{props.config.descending ? "降序" : "升序"}
      </button>
      </Show>
      <Show when={props.config.layout === "board"}>
        <select aria-label="分组字段" value={props.config.groupBy ?? ""}
          onChange={e => setConfig({ groupBy: e.currentTarget.value || null })}>
          {groupable().map(f => <option value={f.id}>按 {f.name} 分列</option>)}
        </select>
      </Show>
      <label class="check archive-check">
        <input type="checkbox" aria-label="归档查询" checked={!!props.config.archived}
          onChange={e => setConfig({ archived: e.currentTarget.checked })} />
        <span>归档</span>
      </label>
      <Show when={props.config.archived}>
        <span class="badge">归档查询</span>
      </Show>
      <Show when={props.loading}><span class="hint" role="status">加载中…</span></Show>

    </div>

    <Show when={filterOpen()}>
      <div class="filter-panel" aria-label="筛选面板">
        <Show when={props.config.filter} fallback={<p class="hint">没有筛选条件。</p>}>
          <FilterEditor root node={props.config.filter!} fields={fields()}
            onChange={node => setConfig({ filter: node })} />
        </Show>
        <button type="button" class="btn" onClick={clearFilter}>清除筛选</button>
      </div>
    </Show>
  </div>
}
