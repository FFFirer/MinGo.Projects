import { createSignal, onSettled, Show } from "solid-js"
import { useParams } from "@solidjs/router"
import { ArrowLeft, Plus, Trash2, createElement } from "lucide"
import { api, errorMessage, type Project, type ToolToken } from "./api"
import { useAuth } from "./Auth"
import { applyLayout, readLayout, type Layout } from "./layout"

export function AdminPage() {
  const params = useParams()
  const userId = useAuth().user()!.id
  const [layout, setLayout] = createSignal(readLayout(userId))
  const [projects, setProjects] = createSignal<Project[]>([])
  const [selected, setSelected] = createSignal("")
  const [error, setError] = createSignal("")
  onSettled(() => {
    void Promise.all([api.listProjects(), api.listProjects(true)]).then(([active, archived]) => {
      const list = [...active, ...archived]
      setProjects(list)
      setSelected(list.find(p => p.id === params.projectId)?.id ?? list[0]?.id ?? "")
    }).catch(e => setError(errorMessage(e)))
  })

  function change(next: Layout) {
    setLayout(next)
    applyLayout(next)
    try {
      localStorage.setItem("layout:" + userId, JSON.stringify(next))
      setError("")
    } catch { setError("浏览器无法保存布局偏好。") }
  }

  return <main class="admin-page">
    <a class="admin-link" href={params.projectId ? "/projects/" + params.projectId : "/"}>
      {createElement(ArrowLeft)}返回项目
    </a>
    <h1>后台管理</h1>
    {error() && <p role="alert" class="banner-error">{error()}</p>}
    <section class="settings-section">
      <h3>页面布局</h3>
      <p class="hint">仅保存在当前浏览器，按账户生效。</p>
      <label class="check"><input type="checkbox" checked={layout().compact}
        onChange={e => change({ ...layout(), compact: e.currentTarget.checked })} />紧凑表格</label>
      <label class="check"><input type="checkbox" checked={layout().wide}
        onChange={e => change({ ...layout(), wide: e.currentTarget.checked })} />加宽项目侧栏</label>
    </section>
    <section class="settings-section">
      <h3>个人工具令牌</h3>
      <Show when={projects().length} fallback={<p class="hint">暂无可用项目</p>}>
        <label class="field-label">所属项目
          <select value={selected()} onChange={e => setSelected(e.currentTarget.value)}>
            {projects().map(p => <option value={p.id}>{p.name}{p.archivedAt ? "（已归档）" : ""}</option>)}
          </select>
        </label>
        <Show keyed when={selected()}>{id => <TokenPanel projectId={id} />}</Show>
      </Show>
    </section>
  </main>
}

function TokenPanel(props: { projectId: string }) {
  const [error, setError] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  const [tokens, setTokens] = createSignal<ToolToken[]>([])
  const [tokenName, setTokenName] = createSignal("")
  const [tokenScope, setTokenScope] = createSignal<"read" | "write">("read")
  const [issuedToken, setIssuedToken] = createSignal("")

  async function refreshTokens() {
    try { setTokens(await api.listTokens(props.projectId)) }
    catch (e) { setError(errorMessage(e)) }
  }

  async function createToken() {
    setError("")
    setBusy(true)
    try {
      const issued = await api.createToken(props.projectId, tokenScope(), tokenName().trim())
      setIssuedToken(issued.token)
      setTokenName("")
      await refreshTokens()
    } catch (e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }

  async function revokeToken(id: string) {
    setError("")
    try {
      await api.revokeToken(id)
      await refreshTokens()
    } catch (e) { setError(errorMessage(e)) }
  }

  onSettled(() => { void refreshTokens() })
  return <>
    {error() && <p role="alert" class="banner-error">{error()}</p>}
      <p class="hint">令牌仅限当前项目，默认只读；明文只在签发时展示一次。外部 Agent 通过 <code>/mcp</code> 使用令牌。</p>
      <div class="row-actions">
        <input class="grow" aria-label="令牌名称" placeholder="例如：交付机器人"
          value={tokenName()} onInput={e => setTokenName(e.currentTarget.value)} />
        <select aria-label="令牌范围" value={tokenScope()}
          onChange={e => setTokenScope(e.currentTarget.value as "read" | "write")}>
          <option value="read">只读</option>
          <option value="write">读写</option>
        </select>
        <button type="button" class="btn btn-primary" aria-label="签发工具令牌"
          disabled={busy()} onClick={() => void createToken()}>
          {createElement(Plus)}签发令牌
        </button>
      </div>
      <Show when={issuedToken()}>
        <div class="banner-error" role="status" aria-label="工具令牌明文">
          <span>仅显示一次，请立即保存：<code>{issuedToken()}</code></span>
          <button type="button" class="btn" onClick={() => setIssuedToken("")}>我已保存</button>
        </div>
      </Show>
      <div class="member-list">
        {tokens().map(token => <div class="member-row" data-token-id={token.id}>
          <span class="grow">
            {token.name} <small>{token.prefix}… · {token.scope === "write" ? "读写" : "只读"}{token.revokedAt ? " · 已撤销" : ""}</small>
          </span>
          <Show when={!token.revokedAt}>
            <button type="button" class="icon-btn" aria-label={`撤销令牌 ${token.name}`}
              title="撤销令牌" onClick={() => void revokeToken(token.id)}>
              {createElement(Trash2)}
            </button>
          </Show>
        </div>)}
      </div>
  </>
}
