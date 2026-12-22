import { Show, createEffect, createSignal, onSettled } from "solid-js"
import { useParams } from "@solidjs/router"
import { KeyRound, Keyboard, Palette, Plus, Save, Trash2, createElement } from "lucide"
import { api, errorMessage, type ToolToken } from "./api"
import { useAuth } from "./Auth"
import { applyLayout, readLayout, writeLayout, type Layout } from "./layout"
import { applyThemePreference, readThemePreference, writeThemePreference, type ThemePreference } from "./theme"
import { SettingsLayout, type SettingsNavItem } from "./SettingsLayout"
import { ErrorState, Spinner } from "./ui"

const SECTIONS = ["appearance", "shortcuts", "tokens"]

const PERSONAL_NAV: SettingsNavItem[] = [
  { id: "appearance", label: "外观与偏好", href: "/settings/personal/appearance", icon: Palette },
  { id: "shortcuts", label: "快捷键帮助", href: "/settings/personal/shortcuts", icon: Keyboard },
  { id: "tokens", label: "个人工具令牌", href: "/settings/personal/tokens", icon: KeyRound }
]

export function TokenPanel() {
  const auth = useAuth()
  const [error, setError] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  const [tokens, setTokens] = createSignal<ToolToken[]>([])
  const [tokenName, setTokenName] = createSignal("")
  const [issuedToken, setIssuedToken] = createSignal("")
  let loading = false

  async function refreshTokens() {
    if (loading) return
    loading = true
    try {
      const user = auth.user()
      if (!user) return
      const list = await api.listTokens()
      if (auth.user()?.id !== user.id) return
      setTokens(list)
    } catch (e) { setError(errorMessage(e)) }
    finally { loading = false }
  }

  createEffect(() => auth.user()?.id ?? "", () => {
    setIssuedToken("")
    setTokens([])
    setTokenName("")
    setError("")
    void refreshTokens()
  })

  async function createToken() {
    if (busy()) return
    setError(""); setBusy(true)
    try {
      const issued = await api.createToken(tokenName().trim() || undefined)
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

  onSettled(() => { /* initial load is triggered by the user effect above */ })

  return <section class="settings-section" aria-label="个人工具令牌">
    <p class="hint">令牌绑定当前账户，权限等同于该账户自身的当前项目权限；明文只在签发时展示一次。外部 Agent 通过 <code>/mcp</code> 使用令牌。</p>
    <Show when={error()}><p role="alert" class="inline-error">{error()}</p></Show>
    <div class="row-actions">
      <input class="grow" aria-label="令牌名称" placeholder="例如：交付机器人"
        value={tokenName()} onInput={e => setTokenName(e.currentTarget.value)} />
      <button type="button" class="btn btn-primary" aria-label="签发工具令牌"
        disabled={busy()} onClick={() => void createToken()}>
        {createElement(Plus)}签发令牌
      </button>
    </div>
    <Show when={issuedToken()}>
      <div class="secret-once" role="status" aria-label="工具令牌明文">
        <div>
          <strong>仅显示一次，请立即保存</strong>
          <code class="token-secret">{issuedToken()}</code>
        </div>
        <button type="button" class="btn" onClick={() => setIssuedToken("")}>我已保存</button>
      </div>
    </Show>
    <div class="member-list token-list">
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
      <Show when={tokens().length === 0}><p class="hint">还没有个人工具令牌。</p></Show>
    </div>
  </section>
}

function AppearanceSection() {
  const auth = useAuth()
  const userId = () => auth.user()?.id ?? ""
  const [themePref, setThemePref] = createSignal<ThemePreference>(readThemePreference(userId()))
  const [layout, setLayout] = createSignal<Layout>(readLayout(userId()))
  const [storageNote, setStorageNote] = createSignal("")

  createEffect(() => auth.user()?.id ?? "", () => {
    setThemePref(readThemePreference(userId()))
    setLayout(readLayout(userId()))
    setStorageNote("")
  })

  function changeTheme(value: string) {
    const preference = value === "light" || value === "dark" ? value : "system"
    setThemePref(preference)
    applyThemePreference(preference)
    if (!writeThemePreference(userId(), preference))
      setStorageNote("浏览器无法保存主题偏好，本次切换仍会生效。")
    else setStorageNote("")
  }

  function changeLayout(compact: boolean) {
    const next = { compact }
    setLayout(next)
    applyLayout(next)
    if (!writeLayout(userId(), next))
      setStorageNote("浏览器无法保存紧凑表格偏好，本次切换仍会生效。")
    else setStorageNote("")
  }

  return <section class="settings-section" aria-label="外观与偏好">
    <h2>外观与偏好</h2>
    <label class="field-label">主题
      <select aria-label="主题偏好" value={themePref()} onChange={e => changeTheme(e.currentTarget.value)}>
        <option value="system">跟随系统</option>
        <option value="light">浅色</option>
        <option value="dark">深色</option>
      </select>
    </label>
    <p class="hint">主题和表格偏好按当前账户保存在此浏览器；登录前跟随系统。</p>
    <label class="check">
      <input type="checkbox" aria-label="紧凑表格" checked={layout().compact}
        onChange={e => changeLayout(e.currentTarget.checked)} />
      <span>紧凑表格（减小表格行高）</span>
    </label>
    <Show when={storageNote()}><p class="hint" role="status">{storageNote()}</p></Show>
    <div class="account-facts">
      <span>当前账户：{auth.user()?.displayName ?? auth.user()?.username}</span>
      <span>用户名：@{auth.user()?.username}</span>
    </div>
  </section>
}

function ShortcutsSection() {
  const rows = [
    ["Esc", "关闭最内层可见浮层/编辑器并恢复焦点"],
    ["Enter", "提交当前行内编辑或快速录入（输入法选词期间不提交）"],
    ["F2", "在聚焦的表格单元格进入编辑"],
    ["Tab", "提交当前表格单元格并移动到下一个单元格"],
    ["Ctrl+Enter", "在评论或 Markdown 编辑器提交当前输入一次"],
    ["Ctrl+S", "在存在保存上下文时保存当前内容（视图、正文或项目设置）"]
  ]
  return <section class="settings-section" aria-label="快捷键帮助">
    <h2>快捷键帮助</h2>
    <p class="hint">快捷键由当前聚焦的最内层编辑器处理，不绑定全局单键。</p>
    <table class="shortcut-table">
      <thead><tr><th>按键</th><th>作用</th></tr></thead>
      <tbody>
        {rows.map(([keys, description]) => <tr><td><kbd>{keys}</kbd></td><td>{description}</td></tr>)}
      </tbody>
    </table>
  </section>
}

export function PersonalSettingsPage() {
  const params = useParams()
  const active = () => params.section || "appearance"
  const known = () => SECTIONS.includes(active())
  return <SettingsLayout title="个人设置" navLabel="个人设置导航" nav={PERSONAL_NAV}
    active={active()} returnHref="/" returnLabel="返回项目列表">
    <Show when={known()} fallback={
      <ErrorState title="设置分组不存在" message="该个人设置页面不存在或参数无效。"
        backHref="/settings/personal/appearance" backLabel="返回个人设置" />
    }>
      <Show when={active() === "appearance"}><AppearanceSection /></Show>
      <Show when={active() === "shortcuts"}><ShortcutsSection /></Show>
      <Show when={active() === "tokens"}>
        <h2>个人工具令牌</h2>
        <TokenPanel />
      </Show>
    </Show>
  </SettingsLayout>
}
