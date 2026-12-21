import { createSignal, Show } from "solid-js"
import { Settings, Layers, LogOut, Menu, Plus, X, createElement } from "lucide"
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
  let dialog!: HTMLDialogElement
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
      dialog.close()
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
      <div class="project-heading">我的项目
        <button type="button" class="icon-btn" aria-label="新建项目" title="新建项目"
          onClick={() => { dialog.showModal(); dialog.querySelector("input")?.focus() }}>{createElement(Plus)}</button>
      </div>
      <nav class="project-list" aria-label="项目列表">
        {props.projects.map(p => <a href={`/projects/${p.id}`}
          class={["project-link", { active: p.id === props.currentId }]}
          aria-current={p.id === props.currentId ? "page" : undefined}
          onClick={() => setOpen(false)}>{p.name}</a>)}
        <Show when={props.projects.length === 0}><p class="hint">还没有项目，先新建一个。</p></Show>
      </nav>
      <a class="admin-link" href={props.currentId ? `/admin/${props.currentId}` : "/admin"}>
        {createElement(Settings)}后台管理
      </a>
      <div class="user-bar">
        {auth.logoutError() && <span role="alert" class="user-bar-error">{auth.logoutError()}</span>}
        <span class="user-name" aria-label="当前用户">
          {auth.user()?.displayName ?? auth.user()?.username}
        </span>
        <button type="button" class="icon-btn logout-btn" aria-label="退出登录" title="退出登录"
          onClick={() => void auth.logout()}>{createElement(LogOut)}</button>
      </div>
    </aside>
    <dialog ref={dialog} class="project-dialog" aria-labelledby="project-heading"
      onCancel={e => { if (creating) e.preventDefault() }}
      onClose={() => { setName(""); setStatuses(""); setError("") }}>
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
          <button type="button" class="btn" disabled={busy()} onClick={() => dialog.close()}>取消</button>
          <button type="submit" class="btn btn-primary" disabled={busy() || !name().trim()}>创建项目</button>
        </footer>
      </form>
    </dialog>
  </>
}
