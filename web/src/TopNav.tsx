import { For, Show, createEffect, createMemo, createSignal, onCleanup } from "solid-js"
import {
  Check, ChevronDown, Columns3, Home, Layers, LogOut, Plus, Search, Settings, ShieldCheck, Table2, User as UserIcon, X,
  createElement
} from "lucide"
import type { Project, SavedView } from "./api"
import { useAuth } from "./Auth"
import { Logo } from "./ui"

function PopoverScrim(props: { onClose: () => void }) {
  return <div class="popover-scrim" onClick={() => props.onClose()} />
}

/**
 * 全站统一的主导航条：所有页面复用同一结构与样式（48px 高、20px 左右内边距、
 * 底部 1px 分隔线、左侧品牌、中部插槽、右侧操作区）。
 */
export function TopNavBar(props: {
  children?: any
  trailing?: any
}) {
  return <header class="nav-primary">
    <a class="nav-brand" href="/" aria-label="MinGo Projects 项目列表">
      <Logo size={22} />
      <span class="nav-brand-text">MinGo Projects</span>
    </a>
    {props.children}
    <div class="nav-spacer" />
    <div class="nav-actions">{props.trailing}</div>
  </header>
}

/** 简单内容页外壳：顶部统一导航 + 居中内容区。 */
export function NavPage(props: { children: any; class?: string; extra?: any }) {
  return <div class="page-shell">
    <TopNavBar trailing={<>{props.extra}<AccountMenu /></>} />
    <main class={["simple-page", props.class]}>{props.children}</main>
  </div>
}

export function AccountMenu() {
  const auth = useAuth()
  const [open, setOpen] = createSignal(false)
  let trigger: HTMLButtonElement | undefined
  const initial = () => (auth.user()?.displayName || auth.user()?.username || "账").slice(0, 1).toUpperCase()

  function close(restore = true) {
    setOpen(false)
    if (restore) queueMicrotask(() => trigger?.focus())
  }

  async function logout() {
    await auth.logout()
    if (!auth.user()) setOpen(false)
  }

  return <div class="account-menu-wrap" onKeyDown={e => {
    if (e.key === "Escape" && open()) { e.preventDefault(); e.stopPropagation(); close() }
  }}>
    <button ref={trigger} type="button" class="icon-btn avatar-btn" aria-label="账户菜单"
      aria-haspopup="menu" aria-expanded={open() ? "true" : "false"} title="账户菜单"
      onClick={() => setOpen(v => !v)}>
      <span class="avatar-initial">{initial()}</span>
    </button>
    <Show when={open()}>
      <PopoverScrim onClose={() => close()} />
      <div class="popover account-menu" aria-label="账户菜单">
        <div class="account-summary">
          <span class="avatar-initial">{initial()}</span>
          <span>
            <strong>{auth.user()?.displayName ?? auth.user()?.username}</strong>
            <small>@{auth.user()?.username}{auth.isAdmin() ? " · 管理员" : ""}</small>
          </span>
        </div>
        <a class="menu-item" href="/settings/personal/appearance"
          onClick={() => close(false)}>{createElement(UserIcon)}个人设置</a>
        <Show when={auth.isAdmin()}>
          <a class="menu-item" href="/settings/system/overview"
            onClick={() => close(false)}>{createElement(ShieldCheck)}系统管理</a>
        </Show>
        <div class="menu-separator" />
        <button type="button" class="menu-item" aria-label="退出登录"
          onClick={() => void logout()}>{createElement(LogOut)}退出登录</button>
        <Show when={auth.logoutError()}>
          <p class="inline-error" role="alert">{auth.logoutError()}</p>
        </Show>
      </div>
    </Show>
  </div>
}

export function ProjectSwitcher(props: { projects: Project[]; current?: Project }) {
  const [open, setOpen] = createSignal(false)
  const [query, setQuery] = createSignal("")
  let trigger: HTMLButtonElement | undefined
  let input: HTMLInputElement | undefined
  const filtered = createMemo(() => {
    const term = query().trim().toLowerCase()
    if (!term) return props.projects
    return props.projects.filter(p =>
      p.name.toLowerCase().includes(term) || (p.description ?? "").toLowerCase().includes(term))
  })

  function show() {
    setQuery("")
    setOpen(true)
    queueMicrotask(() => input?.focus())
  }
  function close(restore = true) {
    setOpen(false)
    if (restore) queueMicrotask(() => trigger?.focus())
  }

  return <div class="project-switcher" onKeyDown={e => {
    if (e.key === "Escape" && open()) { e.preventDefault(); e.stopPropagation(); close() }
  }}>
    <button ref={trigger} type="button" class="project-switch-btn" aria-label="切换项目"
      aria-haspopup="menu" aria-expanded={open() ? "true" : "false"}
      onClick={() => open() ? close() : show()}>
      <span class="project-switch-name">{props.current?.name ?? "选择项目"}</span>
      {createElement(ChevronDown)}
    </button>
    <Show when={open()}>
      <PopoverScrim onClose={() => close()} />
      <div class="popover project-switch-menu" aria-label="切换项目">
        <label class="search-box project-search">
          {createElement(Search)}
          <input ref={input} aria-label="搜索项目" placeholder="搜索项目" value={query()}
            onInput={e => setQuery(e.currentTarget.value)} />
        </label>
        <div class="project-options">
          <For each={filtered()}>{project => <a class="project-option"
            href={`/projects/${project.id}`} aria-current={project.id === props.current?.id ? "true" : undefined}
            onClick={() => close(false)}>
            {createElement(Layers)}
            <span class="project-option-name">{project.name}</span>
            <Show when={project.id === props.current?.id}><span class="check-mark">{createElement(Check)}</span></Show>
          </a>}</For>
          <Show when={filtered().length === 0}><p class="hint empty-menu">没有匹配的项目。</p></Show>
        </div>
        <div class="project-menu-footer">
          <a class="menu-item" href="/" onClick={() => close(false)}>{createElement(Home)}全部项目</a>
        </div>
      </div>
    </Show>
  </div>
}

export function ViewTabs(props: { projectId: string; views: SavedView[]; currentView: SavedView }) {
  const [menuOpen, setMenuOpen] = createSignal(false)
  let trigger: HTMLButtonElement | undefined
  const visibleViews = createMemo(() => {
    const all = props.views
    if (all.length <= 4) return all
    const others = all.filter(v => v.id !== props.currentView.id).slice(0, 3)
    const visibleIds = new Set([props.currentView.id, ...others.map(v => v.id)])
    return all.filter(v => visibleIds.has(v.id))
  })
  const hiddenViews = createMemo(() => {
    const visible = new Set(visibleViews().map(v => v.id))
    return props.views.filter(v => !visible.has(v.id))
  })
  function closeMenu(restore = true) {
    setMenuOpen(false)
    if (restore) queueMicrotask(() => trigger?.focus())
  }
  return <nav class="view-tabs" aria-label="视图标签">
    <For each={visibleViews()}>{view => <a href={`/projects/${props.projectId}/views/${view.id}`}
      class="view-tab" aria-current={view.id === props.currentView.id ? "page" : undefined}
      data-view-id={view.id}>
      {createElement(view.config.layout === "board" ? Columns3 : Table2)}
      <span class="view-tab-label">{view.name}</span>
    </a>}</For>
    <Show when={hiddenViews().length > 0}>
      <div class="more-views" onKeyDown={e => {
        if (e.key === "Escape" && menuOpen()) { e.preventDefault(); e.stopPropagation(); closeMenu() }
      }}>
        <button ref={trigger} type="button" class="btn btn-small more-views-btn"
          aria-label="更多视图" aria-haspopup="menu" aria-expanded={menuOpen() ? "true" : "false"}
          onClick={() => setMenuOpen(v => !v)}>更多视图（{hiddenViews().length}）</button>
        <Show when={menuOpen()}>
          <PopoverScrim onClose={() => closeMenu()} />
          <div class="popover view-more-menu" aria-label="更多视图">
            <For each={props.views}>{view => <a class="menu-item"
              href={`/projects/${props.projectId}/views/${view.id}`}
              aria-current={view.id === props.currentView.id ? "page" : undefined}
              onClick={() => closeMenu(false)}>
              {createElement(view.config.layout === "board" ? Columns3 : Table2)}{view.name}
            </a>}</For>
            <button type="button" class="icon-btn close-popover" aria-label="关闭更多视图"
              onClick={() => closeMenu()}>{createElement(X)}</button>
          </div>
        </Show>
      </div>
    </Show>
  </nav>
}

export function WorkspaceTopNav(props: {
  project: Project
  projects: Project[]
  views: SavedView[]
  currentView: SavedView
  onNewItem: () => void
}) {
  return <TopNavBar trailing={<AccountMenu />}>
    <ProjectSwitcher projects={props.projects} current={props.project} />
    <button type="button" class="btn nav-new-btn" aria-label="新建工作项" title="新建工作项（仅标题）"
      onClick={() => props.onNewItem()}>{createElement(Plus)}<span class="nav-label">新建</span></button>
    <a class="btn nav-all-projects" href="/" aria-label="全部项目" title="全部项目">
      {createElement(Home)}<span class="nav-label">全部项目</span>
    </a>
    <ViewTabs projectId={props.project.id} views={props.views} currentView={props.currentView} />
  </TopNavBar>
}
