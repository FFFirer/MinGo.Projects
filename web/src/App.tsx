import { createEffect, createMemo, createSignal, onCleanup, onSettled, Show } from "solid-js"
import { useBeforeLeave, useNavigate, useParams } from "@solidjs/router"
import { AlertTriangle, FolderKanban, Plus, RotateCcw, Search, X, createElement } from "lucide"
import {
  api, ApiError, errorMessage,
  type Item, type Member, type Project, type QueryGroup, type SavedView, type ViewConfig, type ViewIssue
} from "./api"
import { useAuth } from "./Auth"
import { BoardView } from "./BoardView"
import { DetailDrawer } from "./DetailDrawer"
import { QuickCreateDialog } from "./QuickCreateDialog"
import { AccountMenu, NavPage, TopNavBar, WorkspaceTopNav } from "./TopNav"
import { TableView } from "./TableView"
import { TimelineView } from "./TimelineView"
import { Toolbar } from "./Toolbar"
import { ViewSettingsDialog } from "./ViewSettingsDialog"
import { ConfirmDialog, ErrorState, Spinner, notify, dismissToast } from "./ui"
import {
  cloneConfig, normalizeConfig, queryFromConfig, replaceFieldEverywhere
} from "./query"

function NewProjectDialog(props: {
  open: boolean
  onCreated: (project: Project) => void
  onClose: () => void
}) {
  const [name, setName] = createSignal("")
  const [statuses, setStatuses] = createSignal("")
  const [error, setError] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  let dialog: HTMLDialogElement | undefined
  let creating = false

  createEffect(() => props.open, open => {
    if (open) {
      if (dialog && !dialog.open) {
        dialog.showModal()
        queueMicrotask(() => dialog?.querySelector<HTMLInputElement>("input")?.focus())
      }
    } else if (dialog?.open) {
      dialog.close()
    }
  })

  async function createProject(e: SubmitEvent) {
    e.preventDefault()
    if (creating) return
    const projectName = name().trim()
    if (!projectName) return
    creating = true; setBusy(true); setError("")
    try {
      const raw = statuses().trim()
      const list = raw ? raw.split(/[,，]/).map(value => value.trim()).filter(Boolean) : undefined
      const created = await api.createProject({ name: projectName, statuses: list })
      setName(""); setStatuses(""); setError("")
      dialog?.close()
      props.onCreated(created)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      creating = false; setBusy(false)
    }
  }

  return <dialog ref={el => { dialog = el }} class="project-dialog" aria-labelledby="project-heading"
    onCancel={e => { if (creating) e.preventDefault(); else props.onClose() }}
    onClose={() => {
      setName(""); setStatuses(""); setError("")
      if (props.open) props.onClose()
    }}>
    <form class="new-project-form" onSubmit={e => void createProject(e)}>
      <h2 id="project-heading">新建项目</h2>
      <label class="field-label">项目名称
        <input autofocus required aria-label="新建项目名称" placeholder="输入项目名称" maxlength="200" value={name()}
          onInput={e => setName(e.currentTarget.value)} />
      </label>
      <details>
        <summary>自定义状态</summary>
        <input aria-label="状态列表" placeholder="待处理，进行中，已完成" value={statuses()}
          onInput={e => setStatuses(e.currentTarget.value)} />
        <small>用逗号分隔，首项为默认状态</small>
      </details>
      <Show when={error()}><span class="inline-error" role="alert">{error()}</span></Show>
      <footer class="row-actions">
        <button type="button" class="btn" disabled={busy()} onClick={() => dialog?.close()}>取消</button>
        <button type="submit" class="btn btn-primary" disabled={busy() || !name().trim()}>创建项目</button>
      </footer>
    </form>
  </dialog>
}

export function HomePage() {
  const navigate = useNavigate()
  const [projects, setProjects] = createSignal<Project[]>([])
  const [error, setError] = createSignal("")
  const [loading, setLoading] = createSignal(true)
  const [search, setSearch] = createSignal("")
  const [sort, setSort] = createSignal<"name-asc" | "name-desc">("name-asc")
  const [showArchived, setShowArchived] = createSignal(false)
  const [creating, setCreating] = createSignal(false)
  let createSeq = 0

  async function refresh(includeArchived = showArchived()) {
    const token = ++createSeq
    setLoading(true); setError("")
    try {
      const list = includeArchived
        ? [...await api.listProjects(false), ...await api.listProjects(true)]
        : await api.listProjects(false)
      if (token !== createSeq) return
      setProjects(list)
    } catch (e) {
      if (token === createSeq) setError(errorMessage(e))
    } finally {
      if (token === createSeq) setLoading(false)
    }
  }

  onSettled(() => { void refresh() })

  const visibleProjects = createMemo(() => {
    const term = search().trim().toLowerCase()
    const filtered = projects().filter(project => {
      if (!showArchived() && project.archivedAt) return false
      if (!term) return true
      return project.name.toLowerCase().includes(term) ||
        (project.description ?? "").toLowerCase().includes(term)
    })
    return [...filtered].sort((a, b) => {
      const result = a.name.localeCompare(b.name, "zh-CN")
      return sort() === "name-desc" ? -result : result
    })
  })

  function openCreate() {
    setCreating(true)
  }

  return <div class="home-page">
    <TopNavBar trailing={<>
      <button type="button" class="btn btn-primary" aria-label="新建项目"
        onClick={openCreate}>{createElement(Plus)}新建项目</button>
      <AccountMenu />
    </>} />
    <main class="home-main">
      <div class="home-title">
        <div>
          <h1>项目</h1>
          <p>选择你有权访问的项目，或直接新建项目。</p>
        </div>
      </div>
      <div class="home-controls">
        <label class="search-box">
          {createElement(Search)}
          <input aria-label="搜索项目" placeholder="搜索项目名称或描述" value={search()}
            onInput={e => setSearch(e.currentTarget.value)} />
        </label>
        <select aria-label="项目排序" value={sort()}
          onChange={e => setSort(e.currentTarget.value === "name-desc" ? "name-desc" : "name-asc")}>
          <option value="name-asc">名称 A→Z</option>
          <option value="name-desc">名称 Z→A</option>
        </select>
        <label class="check">
          <input type="checkbox" aria-label="显示归档" checked={showArchived()}
            onChange={e => { const checked = e.currentTarget.checked; setShowArchived(checked); void refresh(checked) }} />
          <span>显示归档</span>
        </label>
      </div>
      <Show when={error()}><p role="alert" class="banner-error">{error()}
        <button type="button" class="btn btn-small" onClick={() => void refresh()}>重试</button>
      </p></Show>
      <Show when={!loading()} fallback={<div class="loading-panel"><Spinner label="加载项目" /><p>正在加载项目…</p></div>}>
        <Show when={visibleProjects().length > 0} fallback={
          <div class="empty-state">
            <Show when={search().trim()} fallback={<>
              <p>{showArchived() ? "还没有项目。" : "还没有可访问的项目。"}</p>
              <button type="button" class="btn btn-primary" onClick={openCreate}>
                {createElement(Plus)}新建项目
              </button>
            </>}>
              <p>没有匹配的项目。</p>
              <button type="button" class="btn" onClick={() => setSearch("")}>清空搜索</button>
            </Show>
          </div>
        }>
          <div class="project-cards">
            {visibleProjects().map(project => <a class="project-card" href={`/projects/${project.id}`}
              aria-label={project.name}>
              <span class="project-card-icon">{createElement(FolderKanban)}</span>
              <strong>{project.name}</strong>
              <Show when={project.description}><span class="project-desc">{project.description}</span></Show>
              <Show when={project.archivedAt}><span class="badge">已归档</span></Show>
            </a>)}
          </div>
        </Show>
      </Show>
    </main>
    <Show when={creating()}>
      <NewProjectDialog open={creating()} onCreated={project => {
        setCreating(false)
        setProjects(old => [...old, project])
        navigate(`/projects/${project.id}`)
      }} onClose={() => setCreating(false)} />
    </Show>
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

  return <NavPage>
    <Show when={loading()} fallback={
      <ErrorState title="无法打开项目" message={error()} backHref="/" backLabel="返回项目列表" />
    }>
      <div class="loading-panel"><Spinner label="正在打开项目" /><h1>正在打开项目</h1><p>正在加载项目视图…</p></div>
    </Show>
  </NavPage>
}

export function NotFoundPage() {
  return <NavPage>
    <ErrorState title="页面不存在" message="链接可能已失效或输入有误，请返回项目列表。" backHref="/" backLabel="返回项目列表" />
  </NavPage>
}

function RepairPanel(props: {
  project: Project
  issues: ViewIssue[]
  busy: boolean
  canWrite: boolean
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
      <p>视图引用了已停用或不存在的字段，查询已暂停。请选择同类型有效字段替换并恢复。</p>
      <Show when={!props.canWrite}><p class="hint">只读成员不能保存视图修复。</p></Show>
    </header>
    {props.issues.map(issue => <div class="repair-row" data-issue-path={issue.path}>
      <span>路径 <code>{issue.path}</code> 引用了{f(issue)}字段“{fieldName(issue)}”</span>
      <select aria-label={`替换字段 ${issue.path}`} value={selection(issue)}
        disabled={!props.canWrite}
        onChange={e => setSelected(old => ({ ...old, [issue.path]: e.currentTarget.value }))}>
        {candidates(issue).map(field => <option value={field.id}>{field.name}</option>)}
      </select>
      <button type="button" class="btn btn-primary" disabled={props.busy || !props.canWrite || !selection(issue)}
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
  const [viewSettingsOpen, setViewSettingsOpen] = createSignal(false)
  const [quickCreateOpen, setQuickCreateOpen] = createSignal(false)
  const [drawerItem, setDrawerItem] = createSignal<Item>()
  const [trashedLinkId, setTrashedLinkId] = createSignal("")
  const [pendingTrash, setPendingTrash] = createSignal<Item>()
  const [trashing, setTrashing] = createSignal(false)
  let checkingTrash = false
  const [repairing, setRepairing] = createSignal(false)
  const [tableDraft, setTableDraft] = createSignal(false)
  const [detailDraft, setDetailDraft] = createSignal(false)
  const [leavePrompt, setLeavePrompt] = createSignal<{ retry: () => void } | null>(null)
  const [closePrompt, setClosePrompt] = createSignal(false)
  let beforeUnloadHandler: ((event: BeforeUnloadEvent) => void) | undefined

  let routeSeq = 0
  let querySeq = 0
  let drawerSeq = 0
  let queryAbort: AbortController | undefined
  let loadingMoreKey: string | undefined
  let lastTrigger: HTMLElement | undefined
  let activeItemId = ""
  let eventSource: EventSource | undefined
  let sseRefreshTimer: number | undefined
  let sseRefreshMembers = false

  const currentUserId = () => auth.user()?.id
  const currentRole = () => members().find(member => member.userId === currentUserId())?.role ?? "Viewer"
  const canWrite = () => currentRole() === "Owner" || currentRole() === "Editor"
  const canChangeLifecycle = () => canWrite() && !!project() && !project()?.archivedAt
  const canTrash = () => currentRole() === "Owner" && canChangeLifecycle()

  const dirty = createMemo(() => {
    const draft = config(), saved = savedConfig()
    return !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved)
  })
  const [navigatingItem, setNavigatingItem] = createSignal(false)
  const tableItems = () => groups().flatMap(group => group.items)
  const shareUrl = () => {
    const p = project(), v = currentView()
    return p && v ? `${window.location.origin}/projects/${p.id}/views/${v.id}` : ""
  }
  const hasActiveFilter = () => {
    const cfg = config()
    return !!cfg && (!!cfg.search?.trim() || !!cfg.filter)
  }
  const businessDraft = () => tableDraft() || detailDraft()

  useBeforeLeave(e => {
    if (!businessDraft() || e.defaultPrevented) return
    e.preventDefault()
    setLeavePrompt({ retry: () => e.retry(true) })
  })

  createEffect(() => businessDraft(), dirty => {
    if (beforeUnloadHandler) {
      window.removeEventListener("beforeunload", beforeUnloadHandler)
      beforeUnloadHandler = undefined
    }
    if (!dirty) return
    beforeUnloadHandler = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", beforeUnloadHandler)
  })

  onCleanup(() => {
    if (beforeUnloadHandler) window.removeEventListener("beforeunload", beforeUnloadHandler)
  })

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
    if (trashedLinkId() && trashedLinkId() !== state.itemId) setTrashedLinkId("")
    if (!state.itemId) {
      if (state.openId) {
        setDrawerItem(undefined)
        restoreFocus()
      }
      return
    }
    if (state.itemId === state.openId || state.itemId === trashedLinkId()) return
    setDrawerItem(undefined)
    if (state.pid) void fetchDrawerItem(state.itemId, state.pid)
  })

  async function fetchDrawerItem(itemId: string, pid: string, background = false) {
    const token = ++drawerSeq
    try {
      const item = await api.getItem(pid, itemId)
      if (token !== drawerSeq || activeItemId !== itemId) return
      setTrashedLinkId("")
      setDrawerItem(item)
    } catch (e) {
      if (token !== drawerSeq || activeItemId !== itemId) return
      if (e instanceof ApiError && e.code === "item_trashed") {
        setTrashedLinkId(itemId)
        setDetailDraft(false)
        setDrawerItem(undefined)
      } else if (!background) {
        setDrawerItem(undefined)
        setError(errorMessage(e))
      }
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
    setLiveState("")
  }

  function closeTransient() {
    setDrawerItem(undefined)
    setTrashedLinkId("")
    setPendingTrash(undefined)
    setViewSettingsOpen(false)
    setQuickCreateOpen(false)
    setRepairing(false)
    setTableDraft(false)
    setDetailDraft(false)
    setLeavePrompt(null)
    setClosePrompt(false)
    restoreFocus()
  }

  function handleAccessLost(message: string) {
    closeEvents()
    setGroups([])
    closeTransient()
    setProject(undefined); setCurrentView(undefined); setViews([]); setMembers([])
    setConfig(undefined); setSavedConfig(undefined); setLoading(false)
    setError(message)
    navigate("/", { replace: true })
    void refreshProjects()
  }

  async function refreshMembers() {
    const p = project()
    if (!p) return
    try {
      const list = await api.listMembers(p.id)
      setMembers(list)
      if (currentUserId() && !list.some(member => member.userId === currentUserId())) {
        handleAccessLost("当前账户已被移除项目访问，项目已关闭。")
      }
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 403)) {
        handleAccessLost("当前账户无权访问项目。")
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
    if (project()?.id === projectId && activeItemId && (drawerItem() || trashedLinkId()))
      await fetchDrawerItem(activeItemId, projectId, true)
  }

  function openEvents(projectId: string) {
    closeEvents()
    if (typeof EventSource === "undefined") return
    const source = new EventSource(`/api/v1/projects/${projectId}/events`)
    eventSource = source
    source.addEventListener("item.changed", () => scheduleLiveRefresh(projectId))
    source.addEventListener("project.changed", () => scheduleLiveRefresh(projectId))
    source.addEventListener("member.changed", () => scheduleLiveRefresh(projectId, true))
    source.addEventListener("access.revoked", () => {
      handleAccessLost("当前账户已被移除项目访问，项目已关闭。")
    })
    source.onopen = () => {
      if (eventSource !== source) return
      setLiveState("")
      void liveRefresh(projectId)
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
    closeTransient()
    setProject(undefined); setCurrentView(undefined); setViews([]); setMembers([])
    setConfig(undefined); setSavedConfig(undefined)
    setGroups([]); setLoading(true); setError(""); setQueryError("")
    try {
      const [proj, view, list, memberList] = await Promise.all([
        api.getProject(projectId), api.getView(projectId, viewId),
        api.listViews(projectId), api.listMembers(projectId)
      ])
      if (token !== routeSeq) return
      setProject(proj)
      setProjects(old => {
        const exists = old.some(p => p.id === proj.id)
        return exists ? old.map(p => p.id === proj.id ? proj : p) : [...old, proj]
      })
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
    layout: "table" | "board" | "timeline", routeToken = routeSeq) {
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

  function reloadData() {
    const p = project(), v = currentView(), cfg = config()
    if (!p || !v || !cfg) return
    void runBaseQuery(p.id, v.id, cfg, cfg.layout)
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
    if (!p || !v || !cfg || !canWrite()) return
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
    if (!p || !cfg || !canWrite()) return
    try {
      const saved = await api.createView(p.id, { name, config: cfg })
      setViews(old => [...old, saved])
      navigate(`/projects/${p.id}/views/${saved.id}`)
    } catch (e) { setError(errorMessage(e)) }
  }

  async function repairView(issue: ViewIssue, replacementId: string) {
    const p = project(), v = currentView(), cfg = config()
    if (!p || !v || !cfg || !issue.fieldId || !canWrite()) return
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

  async function createItemInColumn(title: string, fieldId: string, choiceId: string | null) {
    const p = project(), v = currentView(), cfg = config()
    if (!p || !v || !cfg) return
    await api.createItem(p.id, { title, values: { [fieldId]: choiceId } })
    await runBaseQuery(p.id, v.id, cfg, cfg.layout)
  }

  const archiveToasts = new Set<number>()
  const archivePending = new Set<string>()
  let undoActive = true
  onCleanup(() => {
    undoActive = false
    archiveToasts.forEach(dismissToast)
  })

  function offerArchiveUndo(archived: Item) {
    const projectId = project()!.id
    const toastId = notify("工作项已归档", 10000, { label: "撤销", run: async () => {
      if (!undoActive || project()?.id !== projectId) return
      try {
        await changeArchive(archived)
      } catch (e) {
        if (!undoActive || project()?.id !== projectId) return
        setError(`撤销归档失败：${errorMessage(e)} 请刷新后重试。`)
        reloadData()
      } finally { archiveToasts.delete(toastId) }
    } })
    archiveToasts.add(toastId)
  }

  async function changeArchive(item: Item) {
    if (archivePending.has(item.id)) return
    archivePending.add(item.id)
    try {
      const saved = await api.archiveItem(item.projectId, item.id, !item.isArchived, item.version)
      if (!undoActive || project()?.id !== item.projectId) return
      await itemChanged(saved)
      if (!undoActive || project()?.id !== item.projectId) return
      if (saved.isArchived) offerArchiveUndo(saved)
      else notify(!loading() && !queryError() && !tableItems().some(row => row.id === saved.id)
        ? "工作项已恢复，当前视图未显示该工作项"
        : "工作项已恢复")
    } finally { archivePending.delete(item.id) }
  }

  async function changeArchiveFromTable(item: Item) {
    try { await changeArchive(item) }
    catch (e) {
      if (project()?.id !== item.projectId) return
      const conflict = e instanceof ApiError && e.status === 412
      setError(conflict ? `${errorMessage(e)} 请刷新后重试。` : errorMessage(e))
      if (conflict) reloadData()
    }
  }

  async function openTrashConfirmation(item: Item) {
    if (!canTrash() || checkingTrash || trashing() || pendingTrash() ||
      (drawerItem()?.id === item.id && detailDraft())) return
    checkingTrash = true
    const routeToken = routeSeq
    try {
      await api.checkTrashEligibility(item.projectId, item.id)
      if (routeSeq === routeToken && project()?.id === item.projectId) setPendingTrash(item)
    } catch (e) {
      if (routeSeq === routeToken) notify(errorMessage(e))
    } finally { checkingTrash = false }
  }

  async function confirmTrash() {
    const item = pendingTrash()
    if (!item || trashing() || !canTrash()) return
    const routeToken = routeSeq
    setTrashing(true)
    try {
      await api.trashItem(item.projectId, item.id, item.version)
      if (routeSeq !== routeToken || project()?.id !== item.projectId) return
      if (activeItemId === item.id) finishCloseDetail()
      reloadData()
      notify("工作项已移到回收站")
    } catch (e) {
      if (routeSeq !== routeToken) return
      notify(errorMessage(e))
      if (e instanceof ApiError && e.status === 412) reloadData()
    } finally {
      setPendingTrash(undefined)
      setTrashing(false)
    }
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

  function adjacentAvailable(direction: -1 | 1) {
    if (loading() || navigatingItem()) return false
    const list = tableItems(), index = list.findIndex(item => item.id === drawerItem()?.id)
    if (index < 0) return false
    if (direction === -1) return index > 0
    const groupIndex = groups().findIndex(group => group.items.some(item => item.id === drawerItem()?.id))
    return index < list.length - 1 || groups().slice(groupIndex).some(group => !!group.next)
  }

  async function navigateItem(direction: -1 | 1) {
    if (!adjacentAvailable(direction)) return
    const id = drawerItem()?.id, version = querySeq
    setNavigatingItem(true)
    try {
      // Finish the current group before entering the next displayed group.
      const groupIndex = groups().findIndex(group => group.items.some(item => item.id === id))
      const group = groups()[groupIndex]
      const index = group.items.findIndex(item => item.id === id)
      if (direction === 1 && index === group.items.length - 1 && group.next) {
        await loadMore(group.choiceId)
        if (version !== querySeq || groups()[groupIndex]?.next === group.next) return
      }
      if (direction === -1 && index === 0 && groupIndex > 0) {
        const previous = groups()[groupIndex - 1]
        while (groups()[groupIndex - 1]?.next) {
          const cursor = groups()[groupIndex - 1].next
          await loadMore(previous.choiceId)
          if (version !== querySeq || groups()[groupIndex - 1]?.next === cursor) return
        }
      }
      if (version !== querySeq || drawerItem()?.id !== id) return
      const list = tableItems(), current = list.findIndex(item => item.id === id)
      const target = list[current + direction]
      const p = project(), v = currentView()
      if (target && p && v) navigate(`/projects/${p.id}/views/${v.id}/${target.id}`)
    } finally { setNavigatingItem(false) }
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

  function finishCloseDetail() {
    setClosePrompt(false)
    setDetailDraft(false)
    const p = project(), v = currentView()
    setDrawerItem(undefined)
    if (p && v) navigate(`/projects/${p.id}/views/${v.id}`, { replace: true })
    restoreFocus()
  }

  function closeDetail() {
    if (detailDraft()) {
      setClosePrompt(true)
      return
    }
    finishCloseDetail()
  }

  const errorBanner = <Show when={error() && project()}>
    <div class="banner-error" role="alert">
      <span>{createElement(AlertTriangle)}{error()}</span>
      <button type="button" class="icon-btn" aria-label="关闭错误提示" onClick={() => setError("")}>
        {createElement(X)}
      </button>
    </div>
  </Show>

  return <div class="app-shell">
    <Show when={project() && currentView() && config()} fallback={
      <>
        <TopNavBar trailing={<AccountMenu />} />
        <main class="workspace">
          <Show when={loading()} fallback={
            <ErrorState title="无法打开视图" message={error() || "项目或视图不存在。"}
              backHref="/" backLabel="返回项目列表"
              retry={() => void loadRoute(`${params.projectId ?? ""}|${params.viewId ?? ""}`)} />
          }>
            <div class="loading-panel"><Spinner label="正在加载项目" /><h1>正在加载项目</h1><p>请稍候…</p></div>
          </Show>
        </main>
      </>
    }>
      <div class="workspace-nav">
        <WorkspaceTopNav project={project()!} projects={projects()} views={views()} currentView={currentView()!}
          onNewItem={() => setQuickCreateOpen(true)} />
        <Toolbar project={project()!} currentView={currentView()!} config={config()!}
          dirty={dirty()} loading={loading()} shareUrl={shareUrl()} canWrite={canWrite()}
          onConfigChange={updateDraft}
          onSaveView={saveView}
          onReset={resetDraft}
          onOpenProjectSettings={() => navigate(`/projects/${project()!.id}/settings/general`)}
          onOpenViewSettings={() => setViewSettingsOpen(true)}
          onCreateView={createView} />
      </div>
      <main class="workspace">
        <h1 class="sr-only">{project()!.name}</h1>
        {errorBanner}
        <Show when={trashedLinkId()}>
          <div class="banner-error" role="status">
            <span>工作项已移到回收站。</span>
            <Show when={currentRole() === "Owner"}>
              <button type="button" class="btn btn-small"
                onClick={() => navigate(`/projects/${project()!.id}/settings/trash`)}>打开回收站</button>
            </Show>
            <button type="button" class="icon-btn" aria-label="关闭回收站提示" onClick={finishCloseDetail}>
              {createElement(X)}
            </button>
          </div>
        </Show>
        <Show when={liveState()}>
          <small class="live-status" role="status">{liveState()}</small>
        </Show>
        <Show when={currentView()!.issues.length > 0}>
          <RepairPanel project={project()!} issues={currentView()!.issues} busy={repairing()}
            canWrite={canWrite()}
            onRepair={(issue, replacement) => void repairView(issue, replacement)} />
        </Show>
        <Show when={currentView()!.issues.length === 0}>
          <Show when={queryError()}>
            <div class="banner-error" role="alert">
              <span>{createElement(AlertTriangle)}{queryError()}</span>
              <button type="button" class="btn btn-small" onClick={reloadData}>
                {createElement(RotateCcw)}重试
              </button>
            </div>
          </Show>
          <Show when={config()!.layout === "table"}>
            <TableView canWrite={canWrite()} project={project()!} config={config()!} members={members()}
              items={tableItems()}
              total={groups().reduce((sum, group) => sum + group.total, 0)}
              hasMore={groups().some(group => !!group.next)}
              loading={loading()} onItemChanged={itemChanged}
              onCreateItem={createItem}
              onLoadMore={() => void loadMore(groups()[0]?.choiceId ?? null)}
              onOpenDetail={openDetail}
              canChangeLifecycle={canChangeLifecycle()} onToggleArchive={changeArchiveFromTable}
              canTrash={canTrash()} onTrash={openTrashConfirmation}
              onReset={resetDraft}
              onReloadData={reloadData}
              onError={setError} hasActiveFilter={hasActiveFilter}
              onDraftChange={setTableDraft} />
          </Show>
          <Show when={config()!.layout === "board"}>
            <BoardView project={project()!} config={config()!} members={members()} groups={groups()}
              loading={loading()} canWrite={canWrite()}
              onOpenDetail={openDetail}
              onMove={(id, field, choice, after, before) => void moveItem(id, field, choice, after, before)}
              onLoadMore={choice => void loadMore(choice)}
              onCreateItem={createItemInColumn}
              onReset={resetDraft} hasActiveFilter={hasActiveFilter} />
          </Show>
          <Show when={config()!.layout === "timeline"}>
            <TimelineView project={project()!} config={config()!} items={tableItems()}
              total={groups().reduce((sum, group) => sum + group.total, 0)}
              hasMore={groups().some(group => !!group.next)}
              loading={loading()} canWrite={canWrite()}
              hasActiveFilter={hasActiveFilter}
              onOpenDetail={openDetail}
              onItemChanged={itemChanged}
              onLoadMore={() => void loadMore(groups()[0]?.choiceId ?? null)}
              onReset={resetDraft}
              onError={setError}
              onConfigChange={(next, queryChanged) => updateDraft(next, queryChanged)} />
          </Show>
        </Show>
      </main>
      <Show when={drawerItem() && project()}>
        <DetailDrawer item={drawerItem()!} project={project()!} members={members()}
          canWrite={canWrite()}
          canPrevious={adjacentAvailable(-1)} canNext={adjacentAvailable(1)}
          onNavigate={direction => void navigateItem(direction)}
          onClose={closeDetail} canChangeLifecycle={canChangeLifecycle()} onToggleArchive={changeArchive}
          canTrash={canTrash()} onTrash={openTrashConfirmation}
          onItemChange={itemChanged} onError={setError}
          onDraftChange={setDetailDraft} />
      </Show>
      <Show when={pendingTrash()} keyed>{item =>
        <ConfirmDialog title="移到回收站" danger busy={trashing()} confirmDisabled={!canTrash()}
          message={`#${item.number} ${item.title} 将移到回收站。可在项目设置的「回收站」中恢复。`}
          confirmLabel="移到回收站" onConfirm={() => void confirmTrash()}
          onCancel={() => { if (!trashing()) setPendingTrash(undefined) }} />
      }</Show>
      <Show when={viewSettingsOpen() && project() && config()}>
        <ViewSettingsDialog project={project()!} config={config()!}
          onChange={next => updateDraft(next, false)}
          onClose={() => setViewSettingsOpen(false)} />
      </Show>
      <Show when={quickCreateOpen() && project()}>
        <QuickCreateDialog projectId={project()!.id} canWrite={canWrite()}
          archived={!!project()!.archivedAt}
          onClose={() => setQuickCreateOpen(false)}
          onCreated={() => {
            const p = project(), v = currentView(), cfg = config()
            if (p && v && cfg) return runBaseQuery(p.id, v.id, cfg, cfg.layout)
          }} />
      </Show>
    </Show>
    <Show when={leavePrompt()}>
      <ConfirmDialog title="放弃未提交输入"
        message="切换视图或项目将放弃尚未提交的业务输入；临时视图草稿也会按规则重置。"
        confirmLabel="放弃输入并离开" cancelLabel="继续编辑" danger
        onCancel={() => setLeavePrompt(null)}
        onConfirm={() => {
          const pending = leavePrompt()
          setLeavePrompt(null)
          pending?.retry()
        }} />
    </Show>
    <Show when={closePrompt()}>
      <ConfirmDialog title="放弃未提交输入"
        message="关闭详情将丢弃尚未提交的标题、正文或属性输入。"
        confirmLabel="放弃输入并关闭" cancelLabel="继续编辑" danger
        onCancel={() => setClosePrompt(false)}
        onConfirm={finishCloseDetail} />
    </Show>
  </div>
}
