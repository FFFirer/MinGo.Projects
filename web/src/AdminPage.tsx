import { Show, createSignal, onSettled } from "solid-js"
import { useParams } from "@solidjs/router"
import { ArrowLeft, KeyRound, ShieldCheck, User as UserIcon, createElement } from "lucide"
import { api, errorMessage, type AdminCapabilities, type Project, type User } from "./api"
import { useAuth } from "./Auth"
import { SettingsLayout, type SettingsNavItem } from "./SettingsLayout"
import { NavPage } from "./TopNav"
import { ErrorState, Spinner } from "./ui"

export function AdminPage() {
  const params = useParams()
  const auth = useAuth()
  const projectId = () => (params.projectId ? String(params.projectId) : "")
  return <NavPage class="legacy-admin-page" extra={<>
    <a class="link nav-return" href={projectId() ? `/projects/${projectId()}` : "/"}>
      {createElement(ArrowLeft)}{projectId() ? "返回项目" : "返回项目列表"}
    </a>
  </>}>
    <h1>后台管理入口</h1>
    <p>原“后台管理”中的个人偏好与个人工具令牌已迁移到个人设置；系统管理仅对全局管理员开放。</p>
    <div class="legacy-links">
      <a class="btn" href="/settings/personal/tokens">{createElement(KeyRound)}个人设置与工具令牌</a>
      <Show when={auth.isAdmin()}>
        <a class="btn" href="/settings/system/overview">{createElement(ShieldCheck)}系统管理</a>
      </Show>
    </div>
  </NavPage>
}

export function SystemSettingsPage() {
  const params = useParams()
  const auth = useAuth()
  const [capabilities, setCapabilities] = createSignal<AdminCapabilities>()
  const [projects, setProjects] = createSignal<Project[]>([])
  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal("")

  async function load() {
    if (!auth.isAdmin()) {
      setCapabilities(undefined); setError("forbidden"); setLoading(false)
      return
    }
    setLoading(true); setError("")
    try {
      const [capabilitiesResult, projectList] = await Promise.all([
        api.adminCapabilities(),
        api.listProjects().catch(() => [] as Project[])
      ])
      setCapabilities(capabilitiesResult)
      setProjects(projectList)
    } catch (e) { setError(errorMessage(e)) }
    finally { setLoading(false) }
  }

  onSettled(() => { void load() })

  const active = () => String(params.section ?? "overview")
  const groups = () => capabilities()?.groups ?? []
  const nav = (): SettingsNavItem[] => groups().map(group => ({
    id: group.id, label: group.name, href: `/settings/system/${group.id}`, icon: ShieldCheck
  }))
  const known = () => groups().some(group => group.id === active())
  const returnHref = () => {
    const first = projects()[0]
    return first ? `/projects/${first.id}` : "/"
  }
  const returnLabel = () => projects()[0] ? "返回项目" : "返回项目列表"

  return <Show when={!loading()} fallback={<NavPage class="settings-page-shell">
    <div class="auth-loading" role="status">
      <Spinner label="正在加载系统管理" /><span>正在加载系统管理…</span>
    </div>
  </NavPage>}>
    <Show when={!error() && capabilities()} fallback={
      <NavPage class="settings-page-shell">
        <ErrorState title="无权访问系统管理"
          message={error() && error() !== "forbidden" ? error() : "系统管理仅限全局管理员；当前账户没有可访问的系统分组。"}
          backHref="/" backLabel="返回项目列表"
          retry={error() !== "forbidden" ? () => void load() : undefined} />
      </NavPage>
    }>
      <SettingsLayout title="系统管理" navLabel="系统管理导航" nav={nav()} active={active()}
        returnHref={returnHref()} returnLabel={returnLabel()}>
        <Show when={known()} fallback={
          <ErrorState title="设置分组不存在" message="该系统管理分组不存在或尚未启用。"
            backHref={groups()[0] ? `/settings/system/${groups()[0].id}` : "/settings/system"}
            backLabel="返回系统管理" />
        }>
          <Show when={active() === "users"} fallback={<>
          <section class="settings-section system-overview" aria-label="系统概览">
            <h2>{groups().find(group => group.id === active())?.name ?? "系统概览"}</h2>
            <p class="hint">以下能力来自服务端会话计算的管理权限。</p>
            <dl class="system-facts">
              <dt>当前管理员</dt>
              <dd>{capabilities()!.account.displayName} <small>@{capabilities()!.account.username}</small></dd>
              <dt>已启用系统分组</dt>
              <dd>{groups().map(group => group.name).join("、") || "无"}</dd>
              <dt>系统用户与配置</dt>
              <dd>全局账户在用户管理中维护，项目成员在项目设置中单独添加。</dd>
            </dl>
            <div class="row-actions">
              <a class="btn" href="/">{createElement(UserIcon)}全部项目</a>
            </div>
          </section>
          </>}>
            <UserManagement />
          </Show>
        </Show>
      </SettingsLayout>
    </Show>
  </Show>
}

function UserManagement() {
  const [users, setUsers] = createSignal<User[]>([])
  const [search, setSearch] = createSignal("")
  const [username, setUsername] = createSignal("")
  const [displayName, setDisplayName] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  const [loading, setLoading] = createSignal(false)
  const [error, setError] = createSignal("")
  const [message, setMessage] = createSignal("")
  let passwordInput!: HTMLInputElement
  async function load() {
    setLoading(true); setError("")
    try { setUsers(await api.listUsers(search())) }
    catch (e) { setUsers([]); setError(errorMessage(e)) }
    finally { setLoading(false) }
  }
  async function create(event: SubmitEvent) {
    event.preventDefault()
    if (busy()) return
    setBusy(true); setError(""); setMessage("")
    const pending = api.createUser({ username: username(), displayName: displayName(), password: passwordInput.value })
    passwordInput.value = ""
    try {
      const user = await pending
      setSearch(user.username); setUsername(""); setDisplayName("")
      await load()
      setMessage("账户已创建，请线下交付初始密码。")
    } catch (e) { setError(errorMessage(e)) }
    finally { setBusy(false) }
  }
  onSettled(() => { void load() })
  return <section class="settings-section" aria-label="用户管理">
    <h2>用户管理</h2>
    <p class="hint">全局账户不会自动加入项目。请在项目设置中添加成员。初始密码请线下交付，首次登录无需强制改密。</p>
    <Show when={error()}><p role="alert" class="inline-error">{error()}</p></Show>
    <Show when={message()}><p role="status">{message()}</p></Show>
    <form class="row-actions" onSubmit={e => { e.preventDefault(); void load() }}>
      <input aria-label="搜索账户" placeholder="用户名或显示名" value={search()} onInput={e => setSearch(e.currentTarget.value)} />
      <button class="btn" disabled={loading()} type="submit">搜索</button>
    </form>
    <Show when={!loading()} fallback={<Spinner label="正在加载账户" />}>
      <div class="member-list" aria-label="全局账户列表">
        {users().map(user => <div class="member-row" data-user-id={user.id}><span>{user.displayName} <small>@{user.username}</small></span></div>)}
        <Show when={!users().length}><p>没有匹配的账户。</p></Show>
      </div>
    </Show>
    <h3>创建普通账户</h3>
    <form class="settings-form" onSubmit={e => void create(e)}>
      <label>用户名<input required maxlength={100} autocomplete="off" value={username()} onInput={e => setUsername(e.currentTarget.value)} /></label>
      <label>显示名<input maxlength={200} value={displayName()} onInput={e => setDisplayName(e.currentTarget.value)} /></label>
      <label>初始密码<input ref={passwordInput} type="password" required maxlength={200} autocomplete="new-password" /></label>
      <button class="btn btn-primary" type="submit" disabled={busy()}>创建账户</button>
    </form>
  </section>
}
