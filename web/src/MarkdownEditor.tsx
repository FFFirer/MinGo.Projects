import { Show, createSignal } from "solid-js"
import {
  Bold, Code, Heading2, Italic, Link, List, ListChecks, Quote, Table2, createElement
} from "lucide"
import { renderMarkdown } from "./markdown"
import { isImeEvent } from "./ui"

export function MarkdownEditor(props: {
  value: string
  onChange: (value: string) => void
  label: string
  rows?: number
  placeholder?: string
  busy?: boolean
  submitLabel?: string
  submitDisabled?: boolean
  onSubmit?: () => void | Promise<void>
  error?: string
}) {
  const [mode, setMode] = createSignal<"edit" | "preview">("edit")
  let textarea: HTMLTextAreaElement | undefined
  let sending = false

  function applyWrap(before: string, after: string, placeholder: string) {
    const el = textarea
    if (!el || props.busy) return
    const value = props.value
    const start = el.selectionStart ?? value.length
    const end = el.selectionEnd ?? value.length
    const selected = value.slice(start, end) || placeholder
    const next = value.slice(0, start) + before + selected + after + value.slice(end)
    props.onChange(next)
    setMode("edit")
    queueMicrotask(() => {
      el.focus()
      el.setSelectionRange(start + before.length, start + before.length + selected.length)
    })
  }

  function applyLine(prefix: string, placeholder: string) {
    const el = textarea
    if (!el || props.busy) return
    const value = props.value
    const start = el.selectionStart ?? value.length
    const end = el.selectionEnd ?? value.length
    const lineStart = value.lastIndexOf("\n", Math.max(0, start - 1)) + 1
    const lineEnd = value.indexOf("\n", end)
    const fullEnd = lineEnd < 0 ? value.length : lineEnd
    const selected = value.slice(lineStart, fullEnd) || placeholder
    const lines = selected.split("\n").map(line => prefix + line).join("\n")
    const next = value.slice(0, lineStart) + lines + value.slice(fullEnd)
    props.onChange(next)
    setMode("edit")
    queueMicrotask(() => {
      el.focus()
      el.setSelectionRange(lineStart + lines.length, lineStart + lines.length)
    })
  }

  function insertTable() {
    applyWrap("\n| 列 1 | 列 2 |\n| --- | --- |\n| ", " | 值 |\n", "值")
  }

  async function submitOnce() {
    if (!props.onSubmit || props.busy || props.submitDisabled || sending) return
    sending = true
    try { await props.onSubmit() }
    finally { sending = false }
  }

  function onTextareaKeyDown(e: KeyboardEvent) {
    if (isImeEvent(e)) return
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && props.onSubmit) {
      e.preventDefault(); e.stopPropagation()
      void submitOnce()
    }
  }

  return <div class="markdown-editor">
    <div class="editor-toolbar" role="toolbar" aria-label="Markdown 格式工具栏">
      <div class="editor-modes" role="group" aria-label="编辑模式">
        <button type="button" class="btn btn-small" aria-pressed={mode() === "edit" ? "true" : "false"}
          onClick={() => setMode("edit")}>编写</button>
        <button type="button" class="btn btn-small" aria-pressed={mode() === "preview" ? "true" : "false"}
          onClick={() => setMode("preview")}>预览</button>
      </div>
      <div class="editor-format" role="group" aria-label="格式">
        <button type="button" class="icon-btn" aria-label="插入标题" title="标题"
          onMouseDown={e => e.preventDefault()} onClick={() => applyLine("## ", "标题")}>{createElement(Heading2)}</button>
        <button type="button" class="icon-btn" aria-label="插入加粗" title="加粗 Ctrl+B"
          onMouseDown={e => e.preventDefault()} onClick={() => applyWrap("**", "**", "加粗文本")}>{createElement(Bold)}</button>
        <button type="button" class="icon-btn" aria-label="插入斜体" title="斜体 Ctrl+I"
          onMouseDown={e => e.preventDefault()} onClick={() => applyWrap("*", "*", "斜体文本")}>{createElement(Italic)}</button>
        <button type="button" class="icon-btn" aria-label="插入列表" title="无序列表"
          onMouseDown={e => e.preventDefault()} onClick={() => applyLine("- ", "列表项")}>{createElement(List)}</button>
        <button type="button" class="icon-btn" aria-label="插入任务清单" title="任务清单"
          onMouseDown={e => e.preventDefault()} onClick={() => applyLine("- [ ] ", "任务项")}>{createElement(ListChecks)}</button>
        <button type="button" class="icon-btn" aria-label="插入引用" title="引用"
          onMouseDown={e => e.preventDefault()} onClick={() => applyLine("> ", "引用内容")}>{createElement(Quote)}</button>
        <button type="button" class="icon-btn" aria-label="插入代码" title="代码"
          onMouseDown={e => e.preventDefault()} onClick={() => applyWrap("\n```\n", "\n```\n", "代码")}>{createElement(Code)}</button>
        <button type="button" class="icon-btn" aria-label="插入表格" title="表格"
          onMouseDown={e => e.preventDefault()} onClick={insertTable}>{createElement(Table2)}</button>
        <button type="button" class="icon-btn" aria-label="插入链接" title="链接"
          onMouseDown={e => e.preventDefault()} onClick={() => applyWrap("[", "](https://)", "链接文字")}>{createElement(Link)}</button>
      </div>
    </div>
    <Show when={mode() === "edit"} fallback={
      <div class="markdown editor-preview" aria-label={`${props.label}预览`}
        innerHTML={renderMarkdown(props.value)} />
    }>
      <textarea class="editor-textarea" aria-label={props.label} rows={props.rows ?? 6}
        placeholder={props.placeholder} value={props.value}
        ref={el => { textarea = el }}
        onInput={e => props.onChange(e.currentTarget.value)}
        onKeyDown={onTextareaKeyDown} />
    </Show>
    <Show when={props.error}><p class="inline-error" role="alert">{props.error}</p></Show>
    <Show when={props.onSubmit}>
      <div class="editor-actions">
        <button type="button" class="btn btn-primary" disabled={props.busy || props.submitDisabled}
          title="Ctrl+Enter" onClick={() => void submitOnce()}>
          {props.submitLabel ?? "提交"}
        </button>
      </div>
    </Show>
  </div>
}
