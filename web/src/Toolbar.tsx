import { Show, createSignal } from "solid-js"
import {
  ArrowUpDown, CalendarRange, Columns3, Filter, Link, Plus, RotateCcw, Save, Search, Settings, Share2, Table2, X, createElement
} from "lucide"
import type { Project, SavedView, ViewConfig } from "./api"
import { FilterEditor } from "./FilterEditor"
import { defaultTimelineFields, newCondition } from "./query"
import { Spinner, notify, useNarrow } from "./ui"

export function Toolbar(props: {
  project: Project
  currentView: SavedView
  config: ViewConfig
  dirty: boolean
  loading: boolean
  shareUrl: string
  canWrite: boolean
  onConfigChange: (config: ViewConfig, queryChanged: boolean) => void
  onSaveView: () => Promise<void>
  onReset: () => void
  onOpenProjectSettings: () => void
  onOpenViewSettings: () => void
  onCreateView: (name: string) => Promise<void>
}) {
  const narrow = useNarrow(900)
  const [filterOpen, setFilterOpen] = createSignal(false)
  const [shareOpen, setShareOpen] = createSignal(false)
  const [menuOpen, setMenuOpen] = createSignal(false)
  const [queryOptionsOpen, setQueryOptionsOpen] = createSignal(false)
  const [mobileToolsOpen, setMobileToolsOpen] = createSignal(false)
  const [newViewName, setNewViewName] = createSignal("")
  const [copyMessage, setCopyMessage] = createSignal("")
  let filterBtn: HTMLButtonElement | undefined
  let shareBtn: HTMLButtonElement | undefined
  let menuBtn: HTMLButtonElement | undefined
  let queryOptionsBtn: HTMLButtonElement | undefined
  let mobileToolsBtn: HTMLButtonElement | undefined
  let shareInput: HTMLInputElement | undefined

  const fields = () => props.project.fields.filter(f => !f.disabled)
  const sortable = () => fields().filter(f => ["Text", "URL", "Number", "Date", "Boolean", "SingleSelect"].includes(f.type))
  const groupable = () => fields().filter(f => f.type === "SingleSelect")

  function setConfig(patch: Partial<ViewConfig>, queryChanged = true) {
    props.onConfigChange({ ...props.config, ...patch }, queryChanged)
  }

  function setTimelineLayout() {
    setConfig({
      layout: "timeline",
      ...defaultTimelineFields(props.project, props.config)
    }, true)
  }

  function closeAllPopovers() {
    setFilterOpen(false); setShareOpen(false); setMenuOpen(false)
    setQueryOptionsOpen(false); setMobileToolsOpen(false)
  }

  function toggleFilter() {
    if (!filterOpen() && !props.config.filter)
      setConfig({ filter: { op: "and", children: [newCondition(fields())] } })
    const next = !filterOpen()
    closeAllPopovers()
    setFilterOpen(next)
  }

  function closeFilter() {
    setFilterOpen(false)
    queueMicrotask(() => filterBtn?.focus())
  }

  function clearFilter() {
    setConfig({ filter: null })
    closeFilter()
  }

  function toggleShare() {
    const next = !shareOpen()
    closeAllPopovers()
    setShareOpen(next)
    if (!next) queueMicrotask(() => shareBtn?.focus())
  }

  function closeShare(restore = true) {
    setShareOpen(false)
    if (restore) queueMicrotask(() => shareBtn?.focus())
  }

  function toggleMenu() {
    const next = !menuOpen()
    closeAllPopovers()
    setMenuOpen(next)
    if (!next) queueMicrotask(() => menuBtn?.focus())
  }

  function closeMenu(restore = true) {
    setMenuOpen(false)
    if (restore) queueMicrotask(() => menuBtn?.focus())
  }

  function toggleQueryOptions() {
    const next = !queryOptionsOpen()
    closeAllPopovers()
    setQueryOptionsOpen(next)
  }

  function closeQueryOptions() {
    setQueryOptionsOpen(false)
    queueMicrotask(() => queryOptionsBtn?.focus())
  }

  function toggleMobileTools() {
    const next = !mobileToolsOpen()
    closeAllPopovers()
    setMobileToolsOpen(next)
  }

  function closeMobileTools(restore = true) {
    setMobileToolsOpen(false)
    if (restore) queueMicrotask(() => mobileToolsBtn?.focus())
  }

  async function save() {
    if (!props.canWrite) return
    await props.onSaveView()
  }

  async function createView() {
    const name = newViewName().trim()
    if (!name) return
    await props.onCreateView(name)
    setNewViewName("")
    closeMenu(false)
  }

  async function copyShareLink() {
    try {
      await navigator.clipboard.writeText(props.shareUrl)
      setCopyMessage("已复制")
      notify("已复制分享链接")
    } catch {
      shareInput?.select()
      setCopyMessage("请手动复制链接")
    }
  }

  function queryControls(extraClass = "") {
    return <div class={`query-controls ${extraClass}`}>
      <select aria-label="排序字段" value={props.config.sortBy ?? ""}
        onChange={e => setConfig({ sortBy: e.currentTarget.value || null })}>
        <option value="">手动排序</option>
        {sortable().map(f => <option value={f.id}>按 {f.name}</option>)}
      </select>
      <Show when={props.config.sortBy}>
        <button type="button" class="btn btn-small" aria-label="切换排序方向"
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
      <Show when={props.config.archived}><span class="badge">归档查询</span></Show>
    </div>
  }

  const filterPanel = <Show when={filterOpen()}>
    <div class="filter-panel" role="region" aria-label="筛选面板">
      <Show when={props.config.filter} fallback={<p class="hint">没有筛选条件。</p>}>
        <FilterEditor root node={props.config.filter!} fields={fields()}
          onChange={node => setConfig({ filter: node })} />
      </Show>
      <div class="row-actions">
        <button type="button" class="btn btn-small" onClick={clearFilter}>清除筛选</button>
        <button type="button" class="btn btn-small" onClick={closeFilter}>完成</button>
      </div>
    </div>
  </Show>

  const sharePanel = <Show when={shareOpen()}>
    <div class="popover share-panel" role="dialog" aria-label="分享视图">
      <label class="share-label">分享链接（仅包含视图 ID 与已保存配置）
        <input ref={el => { shareInput = el }} readonly aria-label="分享链接" value={props.shareUrl}
          onFocus={e => e.currentTarget.select()} />
      </label>
      <div class="row-actions">
        <button type="button" class="btn btn-small" onClick={() => void copyShareLink()}>
          {createElement(Link)}复制链接
        </button>
        <Show when={copyMessage()}><span class="hint">{copyMessage()}</span></Show>
        <button type="button" class="icon-btn" aria-label="关闭分享面板" onClick={() => closeShare()}>
          {createElement(X)}
        </button>
      </div>
    </div>
  </Show>

  const viewMenu = <Show when={menuOpen()}>
    <div class="popover view-menu" aria-label="视图菜单"
      onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeMenu() } }}>
      <div class="layout-switch" role="group" aria-label="布局">
        <button type="button" aria-label="表格布局" aria-pressed={props.config.layout === "table" ? "true" : "false"}
          onClick={() => setConfig({ layout: "table" }, true)}>{createElement(Table2)}表格</button>
        <button type="button" aria-label="看板布局" aria-pressed={props.config.layout === "board" ? "true" : "false"}
          onClick={() => setConfig({
            layout: "board",
            groupBy: props.config.groupBy || groupable()[0]?.id || null
          }, true)}>{createElement(Columns3)}看板</button>
        <button type="button" aria-label="路线图布局" aria-pressed={props.config.layout === "timeline" ? "true" : "false"}
          onClick={setTimelineLayout}>{createElement(CalendarRange)}路线图</button>
      </div>
      <Show when={props.canWrite}>
        <div class="popover-row">
          <input aria-label="新视图名称" placeholder="新视图名称" value={newViewName()}
            onInput={e => setNewViewName(e.currentTarget.value)} />
          <button type="button" onClick={() => void createView()}>{createElement(Plus)}另存为</button>
        </div>
      </Show>
      <div class="popover-row">
        <button type="button" class="link-button" onClick={() => { closeMenu(false); props.onOpenProjectSettings() }}>
          {createElement(Settings)}在项目设置中管理视图
        </button>
      </div>
      <button type="button" class="icon-btn close-popover" aria-label="关闭视图菜单"
        onClick={() => closeMenu()}>{createElement(X)}</button>
    </div>
  </Show>

  const actionsDesktop = <Show when={!narrow()}>
    <div class="view-actions">
      <Show when={props.dirty}>
        <span class={["dirty-dot", { readonly: !props.canWrite }]}>{props.canWrite ? "未保存" : "临时修改"}</span>
      </Show>
      <Show when={props.dirty && props.canWrite}>
        <button type="button" class="btn btn-primary" title="保存视图 (Ctrl+S)"
          onClick={() => void save()}>{createElement(Save)}保存视图</button>
      </Show>
      <Show when={props.dirty}>
        <button type="button" class="btn" onClick={() => props.onReset()}>
          {createElement(RotateCcw)}重置
        </button>
      </Show>
      <button ref={el => { shareBtn = el }} type="button" class="btn" aria-expanded={shareOpen() ? "true" : "false"}
        onClick={toggleShare}>{createElement(Share2)}分享</button>
      <button ref={el => { menuBtn = el }} type="button" class="icon-btn" aria-label="视图菜单" title="布局、另存为"
        aria-haspopup="menu" aria-expanded={menuOpen() ? "true" : "false"}
        onClick={toggleMenu}>{createElement(Plus)}</button>
      <button type="button" class="icon-btn" aria-label="列与卡片设置" title="列与卡片设置"
        onClick={() => props.onOpenViewSettings()}>{createElement(Columns3)}</button>
      <button type="button" class="icon-btn" aria-label="项目设置" title="项目设置"
        onClick={() => props.onOpenProjectSettings()}>{createElement(Settings)}</button>
    </div>
  </Show>

  return <div class="toolbar-wrap nav-secondary" onKeyDown={e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      if (props.dirty && props.canWrite) {
        e.preventDefault(); e.stopPropagation(); void save()
      }
      return
    }
    if (e.key === "Escape") {
      if (filterOpen()) { e.preventDefault(); e.stopPropagation(); closeFilter() }
      else if (shareOpen()) { e.preventDefault(); e.stopPropagation(); closeShare() }
      else if (menuOpen()) { e.preventDefault(); e.stopPropagation(); closeMenu() }
      else if (queryOptionsOpen()) { e.preventDefault(); e.stopPropagation(); closeQueryOptions() }
      else if (mobileToolsOpen()) { e.preventDefault(); e.stopPropagation(); closeMobileTools() }
    }
  }}>
    <div class="query-bar">
      <label class="search-box">{createElement(Search)}
        <input aria-label="搜索工作项" placeholder="搜索工作项" value={props.config.search ?? ""}
          onInput={e => setConfig({ search: e.currentTarget.value })} />
      </label>
      <button ref={el => { filterBtn = el }} type="button" class="btn" aria-expanded={filterOpen() ? "true" : "false"}
        title="筛选" onClick={toggleFilter}>{createElement(Filter)}<span class="btn-label">筛选</span></button>

      <Show when={!narrow()}>
        {queryControls("query-controls-desktop")}
      </Show>
      <Show when={narrow()}>
        <div class="query-options-wrap">
          <button ref={el => { queryOptionsBtn = el }} type="button" class="btn" aria-label="查询选项"
            aria-haspopup="dialog" aria-expanded={queryOptionsOpen() ? "true" : "false"}
            title="排序、分组与归档" onClick={toggleQueryOptions}>
            {createElement(ArrowUpDown)}<span class="btn-label">选项</span>
          </button>
          <Show when={queryOptionsOpen()}>
            <div class="popover query-options-popover" role="dialog" aria-label="查询选项">
              {queryControls("query-controls-mobile")}
              <button type="button" class="icon-btn close-popover" aria-label="关闭查询选项"
                onClick={() => closeQueryOptions()}>{createElement(X)}</button>
            </div>
          </Show>
        </div>
        <div class="mobile-tools-wrap">
          <button ref={el => { mobileToolsBtn = el }} type="button" class="btn" aria-label="视图工具"
            aria-haspopup="dialog" aria-expanded={mobileToolsOpen() ? "true" : "false"}
            title="视图工具" onClick={toggleMobileTools}>
            {createElement(Settings)}<span class="btn-label">工具</span>
          </button>
          <Show when={mobileToolsOpen()}>
            <div class="popover mobile-tools-popover" role="dialog" aria-label="视图工具">
              <Show when={props.dirty}>
                <span class={["dirty-dot", { readonly: !props.canWrite }]}>{props.canWrite ? "未保存" : "临时修改"}</span>
              </Show>
              <div class="mobile-tool-actions">
                <Show when={props.dirty && props.canWrite}>
                  <button type="button" class="btn btn-primary" onClick={() => { closeMobileTools(false); void save() }}>
                    {createElement(Save)}保存视图
                  </button>
                </Show>
                <Show when={props.dirty}>
                  <button type="button" class="btn" onClick={() => { props.onReset(); closeMobileTools() }}>
                    {createElement(RotateCcw)}重置
                  </button>
                </Show>
                <button type="button" class="btn" onClick={() => {
                  closeMobileTools(false); setShareOpen(true)
                }}>{createElement(Share2)}分享</button>
                <button type="button" class="btn" onClick={() => {
                  closeMobileTools(false); setMenuOpen(true)
                }}>{createElement(Plus)}布局与另存为</button>
                <button type="button" class="btn" onClick={() => {
                  closeMobileTools(false); props.onOpenViewSettings()
                }}>{createElement(Columns3)}列与卡片设置</button>
                <button type="button" class="btn" onClick={() => {
                  closeMobileTools(false); props.onOpenProjectSettings()
                }}>{createElement(Settings)}项目设置</button>
              </div>
              <button type="button" class="icon-btn close-popover" aria-label="关闭视图工具"
                onClick={() => closeMobileTools()}>{createElement(X)}</button>
            </div>
          </Show>
        </div>
      </Show>

      <Show when={props.loading}><Spinner label="加载中" small /></Show>
    </div>
    {actionsDesktop}
    {filterPanel}
    {sharePanel}
    {viewMenu}
  </div>
}
