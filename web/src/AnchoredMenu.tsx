import { onCleanup, onSettled } from "solid-js"
import { Portal, type JSX } from "@solidjs/web"

/** Viewport-positioned menu outside scrolling and clipping ancestors. */
export function AnchoredMenu(props: {
  anchor: HTMLElement
  label: string
  onClose: () => void
  children: JSX.Element
}) {
  let panel!: HTMLDivElement
  const close = (restoreFocus = false) => {
    props.onClose()
    if (restoreFocus) queueMicrotask(() => {
      if (props.anchor.isConnected) props.anchor.focus({ preventScroll: true })
    })
  }

  onSettled(() => {
    const viewport = window.visualViewport
    function position() {
      const margin = 8
      const left = (viewport?.offsetLeft ?? 0) + margin
      const top = (viewport?.offsetTop ?? 0) + margin
      const right = left + (viewport?.width ?? window.innerWidth) - margin * 2
      const bottom = top + (viewport?.height ?? window.innerHeight) - margin * 2
      const anchor = props.anchor.getBoundingClientRect()
      panel.style.maxWidth = `${Math.max(0, right - left)}px`
      const below = Math.max(0, bottom - anchor.bottom - 4)
      const above = Math.max(0, anchor.top - top - 4)
      panel.style.maxHeight = `${Math.max(below, above)}px`
      const menu = panel.getBoundingClientRect()
      const y = below >= menu.height || below >= above ? anchor.bottom + 4 : anchor.top - menu.height - 4
      panel.style.left = `${Math.max(left, Math.min(anchor.right - menu.width, right - menu.width))}px`
      panel.style.top = `${Math.max(top, Math.min(y, bottom - menu.height))}px`
      panel.style.visibility = "visible"
    }
    position()
    panel.querySelector<HTMLElement>("button")?.focus({ preventScroll: true })
    const outside = (event: PointerEvent) => {
      const target = event.target as Node
      if (!panel.contains(target) && !props.anchor.contains(target)) close()
    }
    const scroll = (event: Event) => {
      if (event.target instanceof Node && panel.contains(event.target)) return
      close()
    }
    const focus = (event: FocusEvent) => {
      if (!panel.contains(event.target as Node) && !props.anchor.contains(event.target as Node)) close()
    }
    document.addEventListener("pointerdown", outside, true)
    document.addEventListener("scroll", scroll, true)
    document.addEventListener("focusin", focus)
    window.addEventListener("resize", position)
    viewport?.addEventListener("resize", position)
    viewport?.addEventListener("scroll", position)
    const observer = new ResizeObserver(position)
    observer.observe(panel)
    onCleanup(() => {
      document.removeEventListener("pointerdown", outside, true)
      document.removeEventListener("scroll", scroll, true)
      document.removeEventListener("focusin", focus)
      window.removeEventListener("resize", position)
      viewport?.removeEventListener("resize", position)
      viewport?.removeEventListener("scroll", position)
      observer.disconnect()
    })
  })

  return <Portal>
    <div ref={panel} class="popover anchored-menu" role="menu" aria-label={props.label}
      onKeyDown={event => {
        if (event.key === "Escape") {
          event.preventDefault(); event.stopPropagation(); close(true)
        } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
          event.preventDefault(); event.stopPropagation()
          const buttons = [...panel.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
          const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
          const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
            : (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length
          buttons[next]?.focus()
        }
      }}>{props.children}</div>
  </Portal>
}
