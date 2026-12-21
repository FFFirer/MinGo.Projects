import { applyLayout, readLayout } from "./layout"
import { createContext, createSignal, onSettled, Show, useContext } from "solid-js"
import { LogIn, ShieldCheck, createElement } from "lucide"
import { api, errorMessage, type User } from "./api"

type AuthState = {
  user: () => User | null
  refresh: () => Promise<void>
  logoutError: () => string
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthState>()

export function useAuth() {
  return useContext(AuthContext)
}

export function AuthGate(props: { children: any }) {
  const [user, setUser] = createSignal<User | null>(null)
  const [initialized, setInitialized] = createSignal(false)
  const [loading, setLoading] = createSignal(true)
  const [username, setUsername] = createSignal("")
  const [displayName, setDisplayName] = createSignal("")
  const [password, setPassword] = createSignal("")
  const [error, setError] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  let submitting = false

  onSettled(() => {
    void refresh()
    const onExpired = () => {
      setUser(null)
      setError("会话已失效，请重新登录。")
    }
    window.addEventListener("mingo-auth-expired", onExpired)
    return () => window.removeEventListener("mingo-auth-expired", onExpired)
  })

  async function refresh() {
    setLoading(true)
    try {
      const status = await api.authStatus()
      setInitialized(status.initialized)
      if (status.user) applyLayout(readLayout(status.user.id))
      setUser(status.user)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault()
    if (submitting) return
    submitting = true; setBusy(true); setError("")
    try {
      const saved = initialized()
        ? await api.login({ username: username(), password: password() })
        : await api.setup({ username: username(), displayName: displayName() || username(), password: password() })
      setInitialized(true)
      applyLayout(readLayout(saved.id))
      setUser(saved)
      setPassword("")
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      submitting = false; setBusy(false)
    }
  }

  async function logout() {
    try { await api.logout() } catch {
      setError("退出登录失败，会话可能仍有效，请重试。")
      return
    }
    setUser(null)
    setError("")
  }

  const state: AuthState = { user, refresh, logout, logoutError: error }

  return <Show when={!loading()} fallback={<main class="auth-page"><p role="status">正在检查登录状态…</p></main>}>
    <Show when={user()} fallback={
      <main class="auth-page">
        <form class="auth-card" onSubmit={e => void submit(e)}>
          <h1>{initialized() ? "登录 MinGo Projects" : "初始化首位管理员"}</h1>
          <p>{initialized()
            ? "使用项目账户登录。未登录请求无法访问受保护 API。"
            : "系统尚未初始化。创建首位 Owner 后，已有项目将归属该账户；初始化只能执行一次。"}</p>
          <label class="field-label">用户名
            <input aria-label="用户名" autocomplete="username" value={username()}
              onInput={e => setUsername(e.currentTarget.value)} required />
          </label>
          <Show when={!initialized()}>
            <label class="field-label">显示名称
              <input aria-label="显示名称" value={displayName()}
                onInput={e => setDisplayName(e.currentTarget.value)} />
            </label>
          </Show>
          <label class="field-label">密码
            <input aria-label="密码" type="password" autocomplete={initialized() ? "current-password" : "new-password"}
              value={password()} onInput={e => setPassword(e.currentTarget.value)} required />
          </label>
          <Show when={error()}><p role="alert" class="inline-error">{error()}</p></Show>
          <button type="submit" class="btn btn-primary" disabled={busy()}>
            {createElement(initialized() ? LogIn : ShieldCheck)}
            {initialized() ? "登录" : "初始化首位管理员"}
          </button>
        </form>
      </main>
    }>
      <AuthContext value={state}>{props.children}</AuthContext>
    </Show>
  </Show>
}
