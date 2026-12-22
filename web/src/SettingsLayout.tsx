import { For, Show, createSignal } from "solid-js"
import { ArrowLeft, Menu, X, createElement } from "lucide"
import { Logo } from "./ui"

export type SettingsNavItem = { id: string; label: string; href: string; icon?: any }

export function SettingsLayout(props: {
  title: string
  navLabel: string
  nav: SettingsNavItem[]
  active: string
  returnHref: string
  returnLabel: string
  children: any
}) {
  const [navOpen, setNavOpen] = createSignal(false)
  return <div class="settings-page">
    <header class="settings-head">
      <a class="settings-brand" href="/" aria-label="MinGo Projects 项目列表"><Logo size={22} /><span>MinGo Projects</span></a>
      <a class="link settings-return" href={props.returnHref}>{createElement(ArrowLeft)}{props.returnLabel}</a>
    </header>
    <div class="settings-shell">
      <div class="settings-mobile-bar">
        <button type="button" class="btn" aria-label="设置导航" aria-expanded={navOpen() ? "true" : "false"}
          onClick={() => setNavOpen(v => !v)}>{createElement(navOpen() ? X : Menu)}设置导航</button>
        <strong>{props.title}</strong>
      </div>
      <Show when={navOpen()}>
        <div class="popover-scrim" onClick={() => setNavOpen(false)} />
      </Show>
      <aside class={["settings-sidebar", { open: navOpen() }]} aria-label={props.navLabel}>
        <div class="settings-sidebar-head">
          <strong>{props.title}</strong>
          <button type="button" class="icon-btn settings-sidebar-close" aria-label="关闭设置导航"
            onClick={() => setNavOpen(false)}>{createElement(X)}</button>
        </div>
        <nav aria-label={props.navLabel}>
          <For each={props.nav}>{item => <a href={item.href}
            class={["settings-nav-link", { active: item.id === props.active }]}
            aria-current={item.id === props.active ? "page" : undefined}
            onClick={() => setNavOpen(false)}>
            {item.icon ? createElement(item.icon) : null}
            <span>{item.label}</span>
          </a>}</For>
        </nav>
      </aside>
      <main class="settings-content" aria-label={props.title}>
        {props.children}
      </main>
    </div>
  </div>
}
