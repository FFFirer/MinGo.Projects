import { createSignal, onSettled, Show } from "solid-js"
import { useParams } from "@solidjs/router"
import { ArrowLeft, Plus, Trash2, createElement } from "lucide"
import { api, errorMessage, type ToolToken } from "./api"
import { useAuth } from "./Auth"
import { applyLayout, readLayout, type Layout } from "./layout"

export function AdminPage() {
  const params = useParams()
  const userId = useAuth().user()!.id
  const [layout, setLayout] = createSignal(readLayout(userId))
  const [error, setError] = createSignal("")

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
      <TokenPanel />
    </section>
  </main>
}

function TokenPanel() {
  const [error, setError] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  const [tokens, setTokens] = createSignal<ToolToken[]>([])
  const [tokenName, setTokenName] = createSignal("")
  const [issuedToken, setIssuedToken] = createSignal("")

  async function refreshTokens() {
    try { setTokens(await api.listTokens()) }
    catch (e) { setError(errorMessage(e)) }
  }

  async function createToken() {
    setError("")
    setBusy(true)
    try {
      const issued = await api.createToken(tokenName().trim())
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
      <p class="hint">令牌绑定当前账户，拥有该账户自身的权限；明文只在签发时展示一次。外部 Agent 通过 <code>/mcp</code> 使用令牌。</p>
      <div class="row-actions">
        <input class="grow" aria-label="令牌名称" placeholder="例如：交付机器人"
          value={tokenName()} onInput={e => setTokenName(e.currentTarget.value)} />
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
            {token.name} <small>{token.prefix}…{token.revokedAt ? " · 已撤销" : ""}</small>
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
