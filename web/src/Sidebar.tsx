import { createSignal, Show } from "solid-js"
import { Layers, LogOut, Menu, Plus, X, createElement } from "lucide"
import { api, errorMessage, type Project } from "./api"
import { useAuth } from "./Auth"

export function Sidebar(props: {
  projects: Project[]
  currentId?: string
  onCreated: (project: Project) => void
}) {
  const auth = useAuth()
  const [open, setOpen] = createSignal(false)
  const [name, setName] = createSignal("")
  const [statuses, setStatuses] = createSignal("")
  const [error, setError] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  let creating = false

  async function createProject(e: SubmitEvent) {
    e.preventDefault()
    if (creating) return
    const projectName = name().trim()
    if (!projectName) return
    creating = true; setBusy(true); setError("")
    try {
      const raw = statuses().trim()
      const list = raw ? raw.split(/[,，]/).map(s => s.trim()).filter(Boolean) : undefined
      const created = await api.createProject({ name: projectName, statuses: list })
      setName(""); setStatuses("")
      setOpen(false)
      props.onCreated(created)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      creating = false; setBusy(false)
    }
  }

  return <>
    <button type="button" class="sidebar-toggle btn" aria-label="切换项目侧栏"
      onClick={() => setOpen(v => !v)}>{createElement(open() ? X : Menu)}项目</button>
    <aside class={["sidebar", { open: open() }]}>
      <div class="brand">
        <strong>{createElement(Layers)} MinGo Projects</strong>
        <button type="button" class="icon-btn sidebar-close" aria-label="关闭项目侧栏"
          onClick={() => setOpen(false)}>{createElement(X)}</button>
      </div>
      <small>我的项目</small>
      <nav class="project-list" aria-label="项目列表">
        {props.projects.map(p => <a href={`/projects/${p.id}`}
          class={["project-link", { active: p.id === props.currentId }]}
          aria-current={p.id === props.currentId ? "page" : undefined}
          onClick={() => setOpen(false)}>{p.name}</a>)}
        <Show when={props.projects.length === 0}><p class="hint">还没有项目，先新建一个。</p></Show>
      </nav>
      <div class="user-bar">
        {auth.logoutError() && <span role="alert" class="user-bar-error">{auth.logoutError()}</span>}
        <span class="user-name" aria-label="当前用户">
          <small>当前用户</small>
          {auth.user()?.displayName ?? auth.user()?.username}
        </span>
        <button type="button" class="btn logout-btn" aria-label="退出登录" title="退出登录"
          onClick={() => void auth.logout()}>{createElement(LogOut)}退出登录</button>
      </div>
      <form class="new-project-form" onSubmit={e => void createProject(e)}>
        <input aria-label="新建项目名称" placeholder="新建项目" maxlength="200" value={name()}
          onInput={e => setName(e.currentTarget.value)} />
        <button type="submit" class="btn btn-primary" aria-label="创建项目" disabled={busy()}>
          {createElement(Plus)}
        </button>
        <details>
          <summary>自定义状态</summary>
          <input aria-label="状态列表" placeholder="待处理，进行中，已完成" value={statuses()}
            onInput={e => setStatuses(e.currentTarget.value)} />
          <small>用逗号分隔，首项为默认状态</small>
        </details>
        <Show when={error()}><span class="inline-error" role="alert">{error()}</span></Show>
      </form>
    </aside>
  </>
}
