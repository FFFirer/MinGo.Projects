import { Show, createSignal, onSettled } from "solid-js"
import { useParams } from "@solidjs/router"
import { ArrowLeft, KeyRound, ShieldCheck, User as UserIcon, createElement } from "lucide"
import { api, errorMessage, type AdminCapabilities, type Project } from "./api"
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
          <section class="settings-section system-overview" aria-label="系统概览">
            <h2>{groups().find(group => group.id === active())?.name ?? "系统概览"}</h2>
            <p class="hint">以下能力来自服务端会话计算的管理权限。</p>
            <dl class="system-facts">
              <dt>当前管理员</dt>
              <dd>{capabilities()!.account.displayName} <small>@{capabilities()!.account.username}</small></dd>
              <dt>已启用系统分组</dt>
              <dd>{groups().map(group => group.name).join("、") || "无"}</dd>
              <dt>系统用户与配置</dt>
              <dd>用户管理与系统配置由后续提案开放；此处不展示虚构数据。</dd>
            </dl>
            <div class="row-actions">
              <a class="btn" href="/">{createElement(UserIcon)}全部项目</a>
            </div>
          </section>
        </Show>
      </SettingsLayout>
    </Show>
  </Show>
}
