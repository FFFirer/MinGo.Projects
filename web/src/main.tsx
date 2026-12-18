import { createSignal } from "solid-js"
import { render } from "@solidjs/web"
import { createElement, Layers, Columns3, Table2, Plus, Search } from "lucide"
import "./style.css"

type Named = { id: string, name: string }
type Field = Named & { key: string, choices: Named[] }
type Project = Named & { fields: Field[] }
type Item = { id: string, title: string, version: number, values: { fieldId: string, choiceId: string | null }[] }

async function request<T>(path = "", body?: object, method = "POST", version?: number): Promise<T> {
  const headers = new Headers({ "Content-Type": "application/json" })
  if (version != null) headers.set("If-Match", '"' + version + '"')
  const response = await fetch("/api/projects" + path, body && {
    method, headers, body: JSON.stringify(body)
  })
  if (response.status === 412) throw new Error("工作项已更新，请重新打开项目后再试。")
  if (!response.ok) throw new Error("请求失败，请检查输入和服务连接后重试。")
  return response.status === 204 ? undefined as T : await response.json()
}

function App() {
  const [projects, setProjects] = createSignal<Project[]>([])
  const [project, setProject] = createSignal<Project>()
  const [items, setItems] = createSignal<Item[]>([])
  const [query, setQuery] = createSignal("")
  const [board, setBoard] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal("")
  const status = () => project()?.fields.find(f => f.key === "status")
  const filtered = () => items().filter(i => i.title.toLowerCase().includes(query().trim().toLowerCase()))
  const selection = (i: Item) => i.values.find(v => v.fieldId === status()?.id)?.choiceId

  async function run(task: () => Promise<void>) {
    setBusy(true)
    setError("")
    try { await task() }
    catch (e) { setError(e instanceof Error ? e.message : "操作失败，请重试。") }
    finally { setBusy(false) }
  }

  async function open(p: Project) {
    const list = await request<Item[]>("/" + p.id + "/items")
    setProject(p)
    setItems(list)
    setQuery("")
  }

  void run(async () => {
    const list = await request<Project[]>()
    setProjects(list)
    if (list.length) await open(list[0])
  })

  function addForm(label: string, save: (name: string, data: FormData) => Promise<void>, configure = false) {
    return <form onSubmit={e => {
      e.preventDefault()
      const form = e.currentTarget
      const data = new FormData(form)
      const name = String(data.get("name")).trim()
      if (name) void run(async () => { await save(name, data); form.reset() })
    }}>
      <input aria-label={label} placeholder={label} name="name" maxlength={200} required />
      <button class="btn btn-sm" aria-label={"添加" + label}>{createElement(Plus)}</button>
      {configure && <details>
        <summary>自定义状态</summary>
        <input name="statuses" aria-label="状态列表" placeholder="待处理，进行中，已完成" />
        <small>用逗号分隔，首项为默认状态</small>
      </details>}
    </form>
  }

  function picker(i: Item) {
    return <select aria-label={i.title + " 状态"} onChange={e => {
      const el = e.currentTarget
      const choiceId = el.value
      const fieldId = status()!.id
      el.value = selection(i)!
      void run(async () => {
        const saved = await request<Item>("/" + project()!.id + "/items/" + i.id + "/fields/" + fieldId, { choiceId }, "PUT", i.version)
        setItems(old => old.map(row => row.id === i.id ? saved : row))
      })
    }}>
      {status()!.choices.map(c => <option value={c.id} selected={selection(i) === c.id}>{c.name}</option>)}
    </select>
  }

  return <fieldset disabled={busy()}>
    <aside>
      <strong>{createElement(Layers)} MinGo Projects</strong>
      <small>我的项目</small>
      {projects().map(p => <button aria-pressed={project()?.id === p.id ? "true" : "false"}
        onClick={() => run(() => open(p))}>{p.name}</button>)}
      {addForm("新建项目", async (name, data) => {
        const raw = String(data.get("statuses")).trim()
        const statuses = raw ? raw.split(/[,，]/).map(s => s.trim()) : undefined
        const p = await request<Project>("", { name, statuses })
        setProjects(old => [...old, p])
        setProject(p)
        setItems([])
        setQuery("")
      }, true)}
    </aside>
    <main>
      {error() && <p role="alert">{error()}</p>}
      {project() ? <>
        <h1>{project()!.name}</h1>
        <nav>
          <button aria-pressed={!board() ? "true" : "false"} onClick={() => setBoard(false)}>{createElement(Table2)}表格</button>
          <button aria-pressed={board() ? "true" : "false"} onClick={() => setBoard(true)}>{createElement(Columns3)}看板</button>
          <label>{createElement(Search)}<input placeholder="搜索工作项" value={query()}
            onInput={e => setQuery(e.currentTarget.value)} /></label>
        </nav>
        {board() ? <div class="board">{status()!.choices.map(c => <section>
          <b>{c.name}</b>
          {filtered().filter(i => selection(i) === c.id).map(i => <article>{i.title}{picker(i)}</article>)}
        </section>)}</div> : <table class="table">
          <thead><tr><th>工作项 · {filtered().length}</th><th>状态</th></tr></thead>
          <tbody>{filtered().map(i => <tr><td>{i.title}</td><td>{picker(i)}</td></tr>)}</tbody>
        </table>}
        {!filtered().length && <p>{query() ? "没有匹配的工作项" : "添加第一个工作项，试试切换视图。"}</p>}
        {addForm("新建工作项", async title => {
          const item = await request<Item>("/" + project()!.id + "/items", { title })
          setItems(old => [...old, item])
          setQuery("")
        })}
      </> : !busy() && <h1>新建项目，开始整理工作</h1>}
    </main>
  </fieldset>
}

render(() => <App />, document.getElementById("root")!)

