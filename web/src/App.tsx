import { createEffect, createMemo, createSignal, onSettled, Show } from "solid-js"
import { useNavigate, useParams } from "@solidjs/router"
import { AlertTriangle, Home, RotateCcw, createElement } from "lucide"
import {
  api, ApiError, errorMessage,
  type Item, type Member, type Project, type QueryGroup, type SavedView, type ViewConfig, type ViewIssue
} from "./api"
import { useAuth } from "./Auth"
import { BoardView } from "./BoardView"
import { DetailDrawer } from "./DetailDrawer"
import { Sidebar } from "./Sidebar"
import { SettingsDialog } from "./SettingsDialog"
import { TableView } from "./TableView"
import { Toolbar } from "./Toolbar"
import { ViewSettingsDialog } from "./ViewSettingsDialog"
import {
  cloneConfig, normalizeConfig, queryFromConfig, replaceFieldEverywhere
} from "./query"

export function HomePage() {
  const navigate = useNavigate()
  const [projects, setProjects] = createSignal<Project[]>([])
  const [error, setError] = createSignal("")
  onSettled(() => { void refresh() })

  async function refresh() {
    try { setProjects(await api.listProjects()) }
    catch (e) { setError(errorMessage(e)) }
  }

  return <div class="app-shell">
    <Sidebar projects={projects()} onCreated={p => {
      setProjects(old => [...old, p])
      navigate(`/projects/${p.id}`)
    }} />
    <main class="home-main">
      <h1>MinGo Projects</h1>
      <p>选择左侧项目开始工作，或新建项目并自定义状态。</p>
      {error() && <p role="alert" class="banner-error">{error()}</p>}
      <div class="project-cards">
        {projects().map(p => <a class="project-card" href={`/projects/${p.id}`}>
          <strong>{p.name}</strong>
          <span>{p.description || "暂无描述"}</span>
        </a>)}
      </div>
    </main>
  </div>
}

export function ProjectRedirectPage() {
  const params = useParams()
  const navigate = useNavigate()
  const [error, setError] = createSignal("")
  const [loading, setLoading] = createSignal(true)
  let seq = 0

  createEffect(() => params.projectId ?? "", projectId => {
    if (!projectId) return
    const token = ++seq
    setLoading(true); setError("")
    void (async () => {
      try {
        const views = await api.listViews(projectId)
        if (token !== seq) return
        const first = views[0]
        if (!first) { setError("项目没有可用视图。"); setLoading(false); return }
        navigate(`/projects/${projectId}/views/${first.id}`, { replace: true })
      } catch (e) {
        if (token !== seq) return
        setError(errorMessage(e)); setLoading(false)
      }
    })()
  })

  return <main class="simple-page">
    <h1>打开项目</h1>
    <Show when={loading()} fallback={<p role="alert">{error()}</p>}>
      <p>正在加载…</p>
    </Show>
    <Show when={error()}><a href="/">返回项目列表</a></Show>
  </main>
}

export function NotFoundPage() {
  return <main class="simple-page">
    <h1>页面不存在</h1>
    <p>链接可能已失效，请返回项目列表。</p>
    <a href="/">返回项目列表</a>
  </main>
}

function RepairPanel(props: {
  project: Project
  issues: ViewIssue[]
  busy: boolean
  onRepair: (issue: ViewIssue, replacementId: string) => void
}) {
  const [selected, setSelected] = createSignal<Record<string, string>>({})
  const candidates = (issue: ViewIssue) => {
    const same = props.project.fields.filter(f => !f.disabled && issue.fieldType && f.type === issue.fieldType)
    return same.length ? same : props.project.fields.filter(f => !f.disabled)
  }
  const selection = (issue: ViewIssue) => selected()[issue.path] ?? candidates(issue)[0]?.id ?? ""
  const fieldName = (issue: ViewIssue) => props.project.fields.find(f => f.id === issue.fieldId)?.name ?? issue.fieldId ?? "未知字段"
  return <section class="repair-panel" role="alert" aria-label="视图配置待修复">
    <header>
      <strong>{createElement(AlertTriangle)}视图配置待修复</strong>
      <p>视图引用了已停用或失效的字段，查询已暂停。请选择同项目的有效字段替换后恢复。</p>
    </header>
    {props.issues.map(issue => <div class="repair-row" data-issue-path={issue.path}>
      <span>条件 <code>{issue.path}</code> 引用了{f(issue)}字段「{fieldName(issue)}」</span>
      <select aria-label={`替换字段 ${issue.path}`} value={selection(issue)}
        onChange={e => setSelected(old => ({ ...old, [issue.path]: e.currentTarget.value }))}>
        {candidates(issue).map(f => <option value={f.id}>{f.name}</option>)}
      </select>
      <button type="button" class="btn btn-primary" disabled={props.busy || !selection(issue)}
        aria-label={`替换并恢复 ${issue.path}`}
        onClick={() => props.onRepair(issue, selection(issue))}>替换并恢复</button>
    </div>)}
  </section>
  function f(issue: ViewIssue) { return issue.code === "field_disabled" ? "已停用" : "失效" }
}

function cloneGroups(groups: QueryGroup[]): QueryGroup[] {
  return groups.map(group => ({
    ...group,
    items: group.items.map(item => ({
      ...item,
      values: item.values.map(value => ({ ...value }))
    }))
  }))
}

export function WorkspacePage() {
  const params = useParams()
  const navigate = useNavigate()
  const auth = useAuth()

  const [projects, setProjects] = createSignal<Project[]>([])
  const [members, setMembers] = createSignal<Member[]>([])
  const [liveState, setLiveState] = createSignal("")
  const [project, setProject] = createSignal<Project>()
  const [views, setViews] = createSignal<SavedView[]>([])
  const [currentView, setCurrentView] = createSignal<SavedView>()
  const [config, setConfig] = createSignal<ViewConfig>()
  const [savedConfig, setSavedConfig] = createSignal<ViewConfig>()
  const [groups, setGroups] = createSignal<QueryGroup[]>([])
  const [loading, setLoading] = createSignal(false)
  const [error, setError] = createSignal("")
  const [queryError, setQueryError] = createSignal("")
  const [settingsOpen, setSettingsOpen] = createSignal(false)
  const [viewSettingsOpen, setViewSettingsOpen] = createSignal(false)
  const [drawerItem, setDrawerItem] = createSignal<Item>()
  const [repairing, setRepairing] = createSignal(false)

  let routeSeq = 0
  let querySeq = 0
  let drawerSeq = 0
  let queryAbort: AbortController | undefined
  let loadingMoreKey: string | undefined
  let lastTrigger: HTMLElement | undefined
  let activeItemId = ""
  let eventSource: EventSource | undefined
  let sseOpened = false
  let sseRefreshTimer: number | undefined
  let sseRefreshMembers = false

  const currentUserId = () => auth.user()?.id
  const currentRole = () => members().find(member => member.userId === currentUserId())?.role ?? "Viewer"
  const canWrite = () => currentRole() === "Owner" || currentRole() === "Editor"

  const dirty = createMemo(() => {
    const draft = config(), saved = savedConfig()
    return !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved)
  })
  const tableItems = () => groups().flatMap(group => group.items)
  const shareUrl = () => {
    const p = project(), v = currentView()
    return p && v ? `${window.location.origin}/projects/${p.id}/views/${v.id}` : ""
  }
  const hasActiveFilter = () => {
    const cfg = config()
    return !!cfg && (!!cfg.search?.trim() || !!cfg.filter)
  }

  onSettled(() => {
    void refreshProjects()
    return () => {
      if (sseRefreshTimer) clearTimeout(sseRefreshTimer)
      eventSource?.close()
      eventSource = undefined
    }
  })

  createEffect(() => `${params.projectId ?? ""}|${params.viewId ?? ""}`, key => {
    void loadRoute(key)
  })
  createEffect(() => {
    const itemId = String(params.itemId ?? "")
    const openItem = drawerItem()
    const openId = openItem?.id ?? ""
    const pid = project()?.id
    const found = itemId && openId !== itemId
      ? groups().flatMap(group => group.items).find(item => item.id === itemId)
      : undefined
    return { itemId, openId, pid, found }
  }, state => {
    activeItemId = state.itemId
    if (!state.itemId) {
      if (state.openId) {
        setDrawerItem(undefined)
        restoreFocus()
      }
      return
    }
    if (state.itemId === state.openId) return
    if (state.found) { setDrawerItem(state.found); return }
    if (state.pid) void fetchDrawerItem(state.itemId, state.pid)
  })

  async function fetchDrawerItem(itemId: string, pid: string) {
    const token = ++drawerSeq
    try {
      const item = await api.getItem(pid, itemId)
      if (token !== drawerSeq || activeItemId !== itemId) return
      setDrawerItem(item)
    } catch (e) {
      if (token !== drawerSeq) return
      setError(errorMessage(e))
    }
  }

  async function refreshProjects() {
    try { setProjects(await api.listProjects()) }
    catch (e) { setError(errorMessage(e)) }
  }

  function closeEvents() {
    if (sseRefreshTimer) { clearTimeout(sseRefreshTimer); sseRefreshTimer = undefined }
    eventSource?.close()
    eventSource = undefined
    sseOpened = false
    setLiveState("")
  }

  async function refreshMembers() {
    const p = project()
    if (!p) return
    try {
      const list = await api.listMembers(p.id)
      setMembers(list)
      if (currentUserId() && !list.some(member => member.userId === currentUserId())) {
        closeEvents()
        setError("当前账户已被移出项目，访问已关闭。")
        setGroups([])
        navigate("/", { replace: true })
        await refreshProjects()
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        closeEvents()
        setError("当前账户已无权访问项目。")
        setGroups([])
        navigate("/", { replace: true })
        await refreshProjects()
      } else setError(errorMessage(e))
    }
  }

  function scheduleLiveRefresh(projectId: string, includeMembers = false) {
    if (String(params.projectId ?? "") !== projectId) return
    if (includeMembers) sseRefreshMembers = true
    if (sseRefreshTimer) clearTimeout(sseRefreshTimer)
    sseRefreshTimer = window.setTimeout(() => {
      sseRefreshTimer = undefined
      void liveRefresh(projectId)
    }, 60)
  }

  async function liveRefresh(projectId: string) {
    if (String(params.projectId ?? "") !== projectId) return
    const p = project(), v = currentView(), cfg = config()
    if (!p || !v || !cfg) return
    if (sseRefreshMembers) {
      sseRefreshMembers = false
      await refreshMembers()
      if (String(params.projectId ?? "") !== projectId) return
      const refreshedProject = project()
      if (!refreshedProject) return
    }
    if (v.issues.length === 0) await runBaseQuery(p.id, v.id, cfg, cfg.layout)
    const open = drawerItem()
    if (open) {
      try {
        const latest = await api.getItem(p.id, open.id)
        setDrawerItem(old => old?.id === latest.id ? latest : old)
      } catch { /* item may no longer be visible/accessible */ }
    }
  }

  function openEvents(projectId: string) {
    closeEvents()
    if (typeof EventSource === "undefined") return
    const source = new EventSource(`/api/projects/${projectId}/events`)
    eventSource = source
    source.addEventListener("item.changed", () => scheduleLiveRefresh(projectId))
    source.addEventListener("project.changed", () => scheduleLiveRefresh(projectId))
    source.addEventListener("member.changed", () => scheduleLiveRefresh(projectId, true))
    source.addEventListener("access.revoked", () => {
      closeEvents()
      setError("当前账户已被移出项目，访问已关闭。")
      setGroups([])
      navigate("/", { replace: true })
      void refreshProjects()
    })
    source.onopen = () => {
      const reconnected = sseOpened
      sseOpened = true
      setLiveState("")
      if (reconnected) void liveRefresh(projectId)
    }
    source.onerror = () => {
      if (eventSource === source) setLiveState("实时连接中断，正在重连，重连后将同步最新数据…")
    }
  }

  function restoreFocus() {
    const target = lastTrigger
    lastTrigger = undefined
    if (target && document.contains(target)) queueMicrotask(() => target.focus())
  }

  async function loadRoute(key: string) {
    const [projectId, viewId] = key.split("|")
    if (!projectId || !viewId) return
    const token = ++routeSeq
    ++querySeq
    queryAbort?.abort(); queryAbort = undefined
    loadingMoreKey = undefined
    drawerSeq++
    closeEvents()
    setGroups([]); setLoading(true); setError(""); setQueryError("")
    setSettingsOpen(false); setViewSettingsOpen(false)
    try {
      const [proj, view, list, memberList] = await Promise.all([
        api.getProject(projectId), api.getView(projectId, viewId),
        api.listViews(projectId), api.listMembers(projectId)
      ])
      if (token !== routeSeq) return
      setProject(proj)
      setProjects(old => old.map(p => p.id === proj.id ? proj : p))
      setViews(list)
      setMembers(memberList)
      setCurrentView(view)
      const saved = normalizeConfig(view.config, proj)
      setSavedConfig(cloneConfig(saved))
      setConfig(cloneConfig(saved))
      openEvents(projectId)
      if (view.issues.length > 0) {
        setLoading(false)
        return
      }
      await runBaseQuery(projectId, viewId, saved, saved.layout, token)
    } catch (e) {
      if (token !== routeSeq) return
      setError(errorMessage(e))
      setLoading(false)
    }
  }

  async function runBaseQuery(projectId: string, viewId: string, cfg: ViewConfig,
    layout: "table" | "board", routeToken = routeSeq) {
    const token = ++querySeq
    queryAbort?.abort()
    const controller = new AbortController()
    queryAbort = controller
    loadingMoreKey = undefined
    setLoading(true); setQueryError("")
    try {
      const result = await api.queryItems(projectId, queryFromConfig(cfg, layout, null), controller.signal)
      if (token !== querySeq || routeToken !== routeSeq || controller.signal.aborted) return
      setGroups(result.groups)
      setLoading(false)
    } catch (e) {
      if (token !== querySeq || routeToken !== routeSeq) return
      if (e instanceof DOMException && e.name === "AbortError") return
      setQueryError(errorMessage(e))
      setLoading(false)
    } finally {
      if (queryAbort === controller) queryAbort = undefined
    }
  }

  function updateDraft(next: ViewConfig, queryChanged: boolean) {
    setConfig(next)
    setError("")
    if (!queryChanged) return
    const p = project(), v = currentView()
    if (!p || !v || v.issues.length > 0) return
    void runBaseQuery(p.id, v.id, next, next.layout)
  }

  async function saveView() {
    const p = project(), v = currentView(), cfg = config()
    if (!p || !v || !cfg) return
    try {
      const saved = await api.updateView(p.id, v.id, { config: cfg })
      const normalized = normalizeConfig(saved.config, p)
      setCurrentView(saved)
      setViews(old => old.map(item => item.id === saved.id ? saved : item))
      setSavedConfig(cloneConfig(normalized))
      setConfig(cloneConfig(normalized))
      setError("")
    } catch (e) { setError(errorMessage(e)) }
  }

  function resetDraft() {
    const saved = savedConfig()
    if (!saved) return
    const next = cloneConfig(saved)
    setConfig(next); setError("")
    const p = project(), v = currentView()
    if (p && v && v.issues.length === 0)
      void runBaseQuery(p.id, v.id, next, next.layout)
  }

  async function createView(name: string) {
    const p = project(), cfg = config()
    if (!p || !cfg) return
    try {
      const saved = await api.createView(p.id, { name, config: cfg })
      setViews(old => [...old, saved])
      navigate(`/projects/${p.id}/views/${saved.id}`)
    } catch (e) { setError(errorMessage(e)) }
  }

  async function copyView() {
    const p = project(), v = currentView()
    if (!p || !v) return
    try {
      const copy = await api.copyView(p.id, v.id, {})
      setViews(old => [...old, copy])
      navigate(`/projects/${p.id}/views/${copy.id}`)
    } catch (e) { setError(errorMessage(e)) }
  }

  async function renameView(name: string) {
    const p = project(), v = currentView()
    if (!p || !v) return
    try {
      const saved = await api.updateView(p.id, v.id, { name })
      setCurrentView(saved)
      setViews(old => old.map(item => item.id === saved.id ? saved : item))
      setError("")
    } catch (e) { setError(errorMessage(e)) }
  }

  async function deleteView() {
    const p = project(), v = currentView()
    if (!p || !v) return
    try {
      await api.deleteView(p.id, v.id)
      const remaining = views().filter(item => item.id !== v.id)
      setViews(remaining)
      const next = remaining[0]
      if (next) navigate(`/projects/${p.id}/views/${next.id}`)
    } catch (e) { setError(errorMessage(e)) }
  }

  async function repairView(issue: ViewIssue, replacementId: string) {
    const p = project(), v = currentView(), cfg = config()
    if (!p || !v || !cfg || !issue.fieldId) return
    const oldField = p.fields.find(f => f.id === issue.fieldId)
    const newField = p.fields.find(f => f.id === replacementId)
    if (!newField) return
    setRepairing(true)
    try {
      const next = replaceFieldEverywhere(cfg, issue.fieldId, oldField, newField)
      const saved = await api.updateView(p.id, v.id, { config: next })
      const normalized = normalizeConfig(saved.config, p)
      setCurrentView(saved)
      setViews(old => old.map(item => item.id === saved.id ? saved : item))
      setSavedConfig(cloneConfig(normalized))
      setConfig(cloneConfig(normalized))
      setError("")
      if (saved.issues.length === 0)
        await runBaseQuery(p.id, v.id, normalized, normalized.layout)
    } catch (e) { setError(errorMessage(e)) }
    finally { setRepairing(false) }
  }

  async function createItem(title: string) {
    const p = project(), v = currentView(), cfg = config()
    if (!p || !v || !cfg) return
    await api.createItem(p.id, { title })
    await runBaseQuery(p.id, v.id, cfg, cfg.layout)
  }

  async function itemChanged(saved: Item) {
    const p = project(), v = currentView(), cfg = config()
    if (!p || !v || !cfg) return
    setDrawerItem(old => old?.id === saved.id ? saved : old)
    await runBaseQuery(p.id, v.id, cfg, cfg.layout)
  }

  async function loadMore(choiceId: string | null) {
    const p = project(), v = currentView(), cfg = config()
    if (!p || !v || !cfg) return
    const group = groups().find(g => g.choiceId === choiceId)
    if (!group?.next) return
    const key = choiceId ?? "unset"
    if (loadingMoreKey) return
    loadingMoreKey = key
    const version = querySeq
    try {
      const result = await api.queryItems(p.id, queryFromConfig(cfg, cfg.layout, group.next))
      if (version !== querySeq) return
      const page = result.groups.find(g => g.choiceId === choiceId)
      if (!page) return
      setGroups(old => old.map(item => {
        if (item.choiceId !== choiceId) return item
        const seen = new Set(item.items.map(row => row.id))
        return {
          ...item, total: page.total, next: page.next,
          items: [...item.items, ...page.items.filter(row => !seen.has(row.id))]
        }
      }))
    } catch (e) {
      if (version === querySeq && !(e instanceof DOMException && e.name === "AbortError"))
        setQueryError(errorMessage(e))
    } finally {
      if (loadingMoreKey === key) loadingMoreKey = undefined
    }
  }

  async function moveItem(itemId: string, fieldId: string, choiceId: string | null,
    afterId: string | null, beforeId: string | null) {
    const p = project(), v = currentView(), cfg = config()
    if (!p || !v || !cfg || cfg.sortBy) return
    const snapshot = cloneGroups(groups())
    const optimistic = cloneGroups(groups())
    const source = optimistic.find(g => g.items.some(item => item.id === itemId))
    const target = optimistic.find(g => g.choiceId === choiceId)
    const found = snapshot.flatMap(g => g.items).find(item => item.id === itemId)
    if (!source || !target || !found) return
    const moved = source.items.find(item => item.id === itemId)!
    source.items = source.items.filter(item => item.id !== itemId)
    if (source !== target) source.total = Math.max(0, source.total - 1)
    if (choiceId === null) moved.values = moved.values.filter(value => value.fieldId !== fieldId)
    else {
      const existing = moved.values.find(value => value.fieldId === fieldId)
      if (existing) { existing.choiceId = choiceId; existing.value = choiceId }
      else moved.values.push({ fieldId, choiceId, value: choiceId })
    }
    let insertAt = target.items.length
    if (afterId) {
      const index = target.items.findIndex(item => item.id === afterId)
      if (index >= 0) insertAt = index + 1
    } else if (beforeId) {
      const index = target.items.findIndex(item => item.id === beforeId)
      if (index >= 0) insertAt = index
    }
    target.items.splice(insertAt, 0, moved)
    if (source !== target) target.total += 1
    setGroups(optimistic)
    try {
      const saved = await api.moveItem(p.id, itemId, { fieldId, choiceId, afterId, beforeId }, found.version)
      setGroups(old => old.map(group => ({
        ...group, items: group.items.map(item => item.id === saved.id ? saved : item)
      })))
      setDrawerItem(old => old?.id === saved.id ? saved : old)
      setError("")
    } catch (e) {
      setGroups(snapshot)
      setError(errorMessage(e))
    }
  }

  function openDetail(item: Item, trigger: HTMLElement) {
    const p = project(), v = currentView()
    if (!p || !v) return
    lastTrigger = trigger
    setDrawerItem(item)
    navigate(`/projects/${p.id}/views/${v.id}/${item.id}`)
  }

  function closeDetail() {
    const p = project(), v = currentView()
    setDrawerItem(undefined)
    if (p && v) navigate(`/projects/${p.id}/views/${v.id}`, { replace: true })
    restoreFocus()
  }

  async function projectChanged(updated: Project) {
    setProject(updated)
    await refreshProjects()
    const v = currentView()
    if (!v) return
    try {
      const fresh = await api.getView(updated.id, v.id)
      setCurrentView(fresh)
      setViews(old => old.map(item => item.id === fresh.id ? fresh : item))
      if (fresh.issues.length > 0) setGroups([])
    } catch (e) { setError(errorMessage(e)) }
  }

  async function afterRepairRefresh() {
    const p = project(), v = currentView()
    if (!p || !v) return
    try {
      await refreshProjects()
      const fresh = await api.getView(p.id, v.id)
      setCurrentView(fresh)
      setViews(old => old.map(item => item.id === fresh.id ? fresh : item))
    } catch (e) { setError(errorMessage(e)) }
  }

  return <div class="app-shell">
    <Sidebar projects={projects()} currentId={String(params.projectId ?? "")} onCreated={p => {
      setProjects(old => [...old, p])
      navigate(`/projects/${p.id}`)
    }} />
    <main class="workspace">
      {error() && <div class="banner-error" role="alert">
        <span>{createElement(AlertTriangle)}{error()}</span>
        <button type="button" class="icon-btn" aria-label="关闭错误提示" onClick={() => setError("")}>×</button>
      </div>}
      <Show when={project() && currentView() && config()} fallback={
        <div class="loading-panel">
          <Show when={loading()} fallback={
            <>
              <h1>无法打开视图</h1>
              {error() && <p>请检查链接或返回项目列表。</p>}
              <a href="/">{createElement(Home)}返回项目列表</a>
            </>
          }>
            <p role="status">正在加载项目…</p>
          </Show>
        </div>
      }>
        <header class="workspace-head">
          <div>
            <h1>{project()!.name}</h1>
            <small>{project()!.description || "暂无描述"}{project()!.archivedAt ? " · 已归档" : ""}</small>
          </div>
          <Show when={liveState()}>
            <small class="live-status" role="status">{liveState()}</small>
          </Show>
        </header>
        <Toolbar project={project()!} views={views()} currentView={currentView()!}
          config={config()!} dirty={dirty()} loading={loading()} shareUrl={shareUrl()}
          onConfigChange={updateDraft}
          onSaveView={saveView}
          onReset={resetDraft}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenViewSettings={() => setViewSettingsOpen(true)}
          onCreateView={createView}
          onCopyView={copyView}
          onRenameView={renameView}
          onDeleteView={deleteView} />

        <Show when={currentView()!.issues.length > 0}>
          <RepairPanel project={project()!} issues={currentView()!.issues}
            busy={repairing()} onRepair={(issue, replacement) => void repairView(issue, replacement)} />
        </Show>
        <Show when={currentView()!.issues.length === 0}>
          <Show when={queryError()}>
            <p class="banner-error" role="alert">{queryError()}</p>
          </Show>
          <Show when={config()!.layout === "table"} fallback={
            <BoardView project={project()!} config={config()!} members={members()}
              groups={groups()} loading={loading()}
              onOpenDetail={openDetail} onMove={(id, field, choice, after, before) =>
                void moveItem(id, field, choice, after, before)}
              onLoadMore={choice => void loadMore(choice)}
              onReset={resetDraft} hasActiveFilter={hasActiveFilter} />
          }>
            <TableView project={project()!} config={config()!} members={members()} items={tableItems()}
              total={groups().reduce((sum, group) => sum + group.total, 0)}
              hasMore={groups().some(group => !!group.next)}
              loading={loading()} onItemChanged={itemChanged}
              onCreateItem={createItem}
              onLoadMore={() => void loadMore(groups()[0]?.choiceId ?? null)}
              onOpenDetail={openDetail}
              onReset={resetDraft} onError={setError} hasActiveFilter={hasActiveFilter} />
          </Show>
        </Show>

        <Show when={drawerItem() && project()}>
          <DetailDrawer item={drawerItem()!} project={project()!} members={members()}
            canWrite={canWrite()}
            onClose={closeDetail} onItemChange={itemChanged} onError={setError} />
        </Show>
        <Show when={settingsOpen() && project() && config()}>
          <SettingsDialog project={project()!} config={config()!} members={members()}
            currentRole={currentRole()}
            onProjectChange={updated => void projectChanged(updated)}
            onConfigChange={next => updateDraft(next, false)}
            onMembersChanged={refreshMembers}
            onClose={() => { setSettingsOpen(false); void afterRepairRefresh() }}
            onError={setError} />
        </Show>
        <Show when={viewSettingsOpen() && project() && config()}>
          <ViewSettingsDialog project={project()!} config={config()!}
            onChange={next => updateDraft(next, false)}
            onClose={() => setViewSettingsOpen(false)} />
        </Show>
      </Show>
    </main>
  </div>
}
