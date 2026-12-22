import { For, Show, createSignal, onCleanup, onSettled } from "solid-js"
import { AlertTriangle, CheckCircle2, X, createElement } from "lucide"

export function isImeEvent(e: KeyboardEvent): boolean {
  return e.isComposing || e.keyCode === 229 || (e as KeyboardEvent & { keyCode?: number }).keyCode === 229
}

export function Logo(props: { size?: number }) {
  return <svg class="brand-logo" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
    style={{ width: `${props.size ?? 22}px`, height: `${props.size ?? 22}px` }} aria-hidden="true">
    <rect x="2" y="2" width="20" height="20" rx="5" />
    <path d="M7 17V7l5 4 5-4v10" />
  </svg>
}

export function Spinner(props: { label?: string; small?: boolean }) {
  return <span class={["spinner", { small: props.small }]} role="status" aria-label={props.label ?? "加载中"}>
    <span class="sr-only">{props.label ?? "加载中"}</span>
  </span>
}

export function ErrorState(props: {
  title: string
  message?: string
  backHref?: string
  backLabel?: string
  retry?: () => void
  retryLabel?: string
}) {
  return <section class="error-state" role="alert">
    <span class="error-icon">{createElement(AlertTriangle)}</span>
    <h1>{props.title}</h1>
    <Show when={props.message}><p>{props.message}</p></Show>
    <div class="row-actions">
      <Show when={props.retry}>
        <button type="button" class="btn" onClick={() => props.retry?.()}>{props.retryLabel ?? "重试"}</button>
      </Show>
      <Show when={props.backHref}>
        <a class="link" href={props.backHref}>{props.backLabel ?? "返回项目列表"}</a>
      </Show>
    </div>
  </section>
}

type ToastAction = { label: string; run: () => Promise<void> }
type ToastItem = { id: number; message: string; action?: ToastAction; busy?: boolean }
const [toasts, setToasts] = createSignal<ToastItem[]>([])
let toastSeq = 0

export function dismissToast(id: number) {
  setToasts(old => old.filter(item => item.id !== id))
}

export function notify(message: string, duration = 2600, action?: ToastAction) {
  const id = ++toastSeq
  setToasts(old => [...old.slice(-3), { id, message, action }])
  window.setTimeout(() => dismissToast(id), duration)
  return id
}

async function runToastAction(id: number) {
  const toast = toasts().find(item => item.id === id)
  if (!toast?.action || toast.busy) return
  setToasts(old => old.map(item => item.id === id ? { ...item, busy: true } : item))
  try { await toast.action.run() } finally { dismissToast(id) }
}

export function ToastHost() {
  return <div class="toast-host" aria-live="polite" aria-atomic="false">
    <For each={toasts()}>{toast => <div class="toast" role="status" data-toast-id={toast.id}>
      <span>{createElement(CheckCircle2)}{toast.message}</span>
      <Show when={toast.action}>
        <button type="button" class="btn btn-small" disabled={toast.busy}
          onClick={() => void runToastAction(toast.id)}>{toast.busy ? "处理中…" : toast.action!.label}</button>
      </Show>
      <button type="button" class="icon-btn" aria-label="关闭提示" onClick={() => dismissToast(toast.id)}>
        {createElement(X)}
      </button>
    </div>}</For>
  </div>
}

export function ConfirmDialog(props: {
  title: string
  message?: string
  confirmLabel: string
  cancelLabel?: string
  danger?: boolean
  busy?: boolean
  confirmDisabled?: boolean
  onConfirm: () => void
  onCancel: () => void
  children?: any
}) {
  let cancelRef: HTMLButtonElement | undefined
  let previous: HTMLElement | undefined
  onSettled(() => {
    previous = document.activeElement instanceof HTMLElement ? document.activeElement : undefined
    queueMicrotask(() => cancelRef?.focus())
  })
  onCleanup(() => {
    const target = previous
    if (target && document.contains(target)) queueMicrotask(() => target.focus())
  })
  return <div class="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) props.onCancel() }}>
    <section class="modal-panel confirm-panel" role="alertdialog" aria-modal="true" aria-label={props.title}
      onKeyDown={e => {
        if (e.key === "Escape") {
          e.preventDefault(); e.stopPropagation(); props.onCancel()
        }
      }}>
      <header class="modal-head">
        <h2>{props.title}</h2>
        <button type="button" class="icon-btn" aria-label="关闭确认框" onClick={() => props.onCancel()}>
          {createElement(X)}
        </button>
      </header>
      <div class="confirm-body">
        <Show when={props.message}><p>{props.message}</p></Show>
        {props.children}
      </div>
      <footer class="confirm-actions">
        <button ref={cancelRef} type="button" class="btn" disabled={props.busy} onClick={() => props.onCancel()}>
          {props.cancelLabel ?? "取消"}
        </button>
        <button type="button" class={["btn", props.danger ? "btn-danger" : "btn-primary"]}
          disabled={props.busy || props.confirmDisabled} onClick={() => props.onConfirm()}>
          {props.confirmLabel}
        </button>
      </footer>
    </section>
  </div>
}

export function useNarrow(breakpoint = 900): () => boolean {
  const query = `(max-width: ${breakpoint}px)`
  const media = typeof window !== "undefined" && window.matchMedia ? window.matchMedia(query) : undefined
  const [narrow, setNarrow] = createSignal(media?.matches ?? false)
  if (media) {
    const onChange = (event: MediaQueryListEvent) => setNarrow(event.matches)
    media.addEventListener?.("change", onChange)
    onCleanup(() => media.removeEventListener?.("change", onChange))
  }
  return narrow
}
