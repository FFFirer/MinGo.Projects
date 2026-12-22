import { Show, createSignal, onCleanup, onSettled } from "solid-js"
import { Plus, X, createElement } from "lucide"
import { api, errorMessage } from "./api"
import { isImeEvent, Spinner } from "./ui"

export function QuickCreateDialog(props: {
  projectId: string
  canWrite: boolean
  archived: boolean
  onCreated: () => Promise<void> | void
  onClose: () => void
}) {
  const [title, setTitle] = createSignal("")
  const [error, setError] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  const [composing, setComposing] = createSignal(false)
  let input: HTMLInputElement | undefined
  let previous: HTMLElement | undefined
  let creating = false

  onSettled(() => {
    previous = document.activeElement instanceof HTMLElement ? document.activeElement : undefined
    queueMicrotask(() => input?.focus())
  })
  onCleanup(() => {
    const target = previous
    if (target && document.contains(target)) queueMicrotask(() => target.focus())
  })

  async function submit(e?: SubmitEvent) {
    e?.preventDefault()
    if (creating || composing()) return
    const value = title().trim()
    if (!value) return
    if (!props.canWrite || props.archived) {
      setError(props.archived ? "项目已归档，不能新增工作项。" : "当前角色无权创建工作项。")
      return
    }
    creating = true; setBusy(true); setError("")
    try {
      await api.createItem(props.projectId, { title: value })
      setTitle("")
      await props.onCreated()
      queueMicrotask(() => input?.focus())
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      creating = false; setBusy(false)
    }
  }

  return <div class="modal-backdrop quick-create-backdrop" onClick={e => { if (e.target === e.currentTarget) props.onClose() }}>
    <section class="modal-panel quick-create-panel" role="dialog" aria-modal="true" aria-label="快速创建工作项"
      onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); props.onClose() } }}>
      <header class="modal-head">
        <h2>新建工作项</h2>
        <button type="button" class="icon-btn" aria-label="关闭快速创建" onClick={() => props.onClose()}>
          {createElement(X)}
        </button>
      </header>
      <form class="quick-create-form" onSubmit={e => void submit(e)}>
        <label class="field-label">标题
          <input ref={el => { input = el }} aria-label="快速创建标题" placeholder="输入标题按 Enter 创建"
            maxlength="200" value={title()}
            onInput={e => setTitle(e.currentTarget.value)}
            onCompositionStart={() => setComposing(true)}
            onCompositionEnd={() => setComposing(false)}
            onKeyDown={e => {
              if (e.key === "Enter" && (isImeEvent(e) || composing())) {
                e.preventDefault(); e.stopPropagation()
              }
            }} />
        </label>
        <Show when={error()}><p class="inline-error" role="alert">{error()}</p></Show>
        <div class="row-actions quick-create-actions">
          <span class="hint">Enter 连续创建，Esc 关闭</span>
          <button type="submit" class="btn btn-primary" disabled={busy() || !title().trim() || !props.canWrite || props.archived}>
            {busy() ? <Spinner label="正在创建" small /> : createElement(Plus)}创建
          </button>
        </div>
      </form>
    </section>
  </div>
}
