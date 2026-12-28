import { For, Show, createEffect, createSignal, onCleanup, onSettled } from "solid-js"
import {
  Archive, ArchiveRestore, Copy, MessageSquare, Pencil, Play, Send, X, createElement
} from "lucide"
import {
  api, ApiError, errorMessage,
  type Activity, type Comment, type ExternalRun, type Field, type Item, type Member, type Project
} from "./api"
import { MarkdownEditor } from "./MarkdownEditor"
import { renderMarkdown } from "./markdown"
import { displayFieldValue, fieldValue } from "./query"
import { ConfirmDialog, isImeEvent } from "./ui"

function hasValue(value: unknown): boolean {
  return value !== undefined && value !== null && value !== "" && !(Array.isArray(value) && value.length === 0)
}

function rawToDraft(field: Field, value: unknown): string | string[] {
  if (field.type === "MultiSelect" || field.type === "User")
    return Array.isArray(value) ? value.map(String) : []
  if (field.type === "Boolean") return value === true ? "true" : value === false ? "false" : ""
  if (value === undefined || value === null) return ""
  return String(value)
}

function draftToValue(field: Field, draft: string | string[]): unknown {
  if (field.type === "MultiSelect" || field.type === "User") {
    const ids = Array.isArray(draft) ? draft : []
    return ids.length ? ids : undefined
  }
  const text = String(draft)
  if (field.type === "Boolean") return text === "" ? undefined : text === "true"
  if (field.type === "Number") return text.trim() === "" ? undefined : Number(text.trim())
  if (field.type === "SingleSelect") return text === "" ? undefined : text
  return text
}

function PropertyRow(props: {
  projectId: string
  item: Item
  field: Field
  members: Member[]
  canWrite: boolean
  conflictActive: () => boolean
  resetToken: () => number
  onSaved: (item: Item) => void
  onConflict: (localText: string, current: Item) => void
  onError: (message: string) => void
  onDirtyChange?: (dirty: boolean) => void
}) {
  const initial = () => rawToDraft(props.field, fieldValue(props.item, props.field.id))
  const [draft, setDraft] = createSignal<string | string[]>(initial())
  const [dirty, setDirty] = createSignal(false)
  const [baseVersion, setBaseVersion] = createSignal(props.item.version)
  const [saving, setSaving] = createSignal(false)
  const [error, setError] = createSignal("")
  const valueKey = () => JSON.stringify(fieldValue(props.item, props.field.id) ?? null)

  createEffect(() => `${props.item.id}|${valueKey()}`, () => {
    if (!dirty()) {
      setDraft(initial())
      setBaseVersion(props.item.version)
      setError("")
    }
  })
  createEffect(() => props.resetToken(), () => {
    setDirty(false); setDraft(initial()); setBaseVersion(props.item.version); setError("")
  })
  createEffect(() => dirty(), dirty => { props.onDirtyChange?.(dirty) })
  onCleanup(() => props.onDirtyChange?.(false))

  function beginChange() {
    if (!dirty()) {
      setBaseVersion(props.item.version)
      setDirty(true)
    }
    setError("")
  }

  function localText(): string {
    const value = draftToValue(props.field, draft())
    return displayFieldValue(props.field, value, props.members)
  }

  async function save() {
    if (!props.canWrite || !dirty() || saving() || props.conflictActive()) return
    const value = draftToValue(props.field, draft())
    if (props.field.type === "Number" && value !== undefined &&
      (typeof value !== "number" || !Number.isFinite(value))) {
      setError("请输入有效数字"); return
    }
    if (props.field.key === "status" && value === undefined) {
      setError("状态为必填字段，不能清空。"); return
    }
    setSaving(true); setError("")
    try {
      const saved = await api.setFieldValue(props.projectId, props.item.id, props.field.id, value, baseVersion())
      setDirty(false); setBaseVersion(saved.version)
      setDraft(rawToDraft(props.field, fieldValue(saved, props.field.id)))
      props.onSaved(saved)
    } catch (e) {
      if (e instanceof ApiError && e.status === 412 && e.current) {
        props.onConflict(localText(), e.current as Item)
      } else {
        const message = errorMessage(e)
        setError(message); props.onError(message)
      }
    } finally { setSaving(false) }
  }

  function blurSave() {
    if (dirty() && !saving() && !props.conflictActive()) void save()
  }

  function resetLocal() {
    setDraft(initial()); setDirty(false); setError(""); setBaseVersion(props.item.version)
  }

  const inputKeyDown = (e: KeyboardEvent, blurOnEnter = true) => {
    if (e.key === "Escape") {
      e.preventDefault(); e.stopPropagation(); resetLocal()
    } else if (e.key === "Enter" && blurOnEnter && !isImeEvent(e)) {
      e.preventDefault(); (e.currentTarget as HTMLElement).blur()
    }
  }

  return <div class="drawer-value" data-field-id={props.field.id}>
    <dt>{props.field.name}</dt>
    <dd>
      <Show when={props.canWrite} fallback={displayFieldValue(props.field, fieldValue(props.item, props.field.id), props.members)}>
        <Show when={props.field.type === "SingleSelect"}>
          <select class="drawer-property-input" aria-label={`属性 ${props.field.name}`}
            value={String(draft())} disabled={saving()}
            onFocus={() => { if (!dirty()) setBaseVersion(props.item.version) }}
            onChange={e => { beginChange(); setDraft(e.currentTarget.value) }}
            onBlur={blurSave}>
            {props.field.key !== "status" && <option value="">未设置</option>}
            {props.field.choices.map(choice => <option value={choice.id}>{choice.name}</option>)}
          </select>
        </Show>
        <Show when={props.field.type === "Boolean"}>
          <select class="drawer-property-input" aria-label={`属性 ${props.field.name}`}
            value={String(draft())} disabled={saving()}
            onFocus={() => { if (!dirty()) setBaseVersion(props.item.version) }}
            onChange={e => { beginChange(); setDraft(e.currentTarget.value) }}
            onBlur={blurSave}>
            <option value="">未设置</option>
            <option value="true">是</option>
            <option value="false">否</option>
          </select>
        </Show>
        <Show when={props.field.type === "MultiSelect" || props.field.type === "User"}>
          <div class="multi-editor drawer-multi" tabindex="0" aria-label={`属性 ${props.field.name}`}
            onFocusOut={e => {
              const next = e.relatedTarget as Node | null
              if (next && e.currentTarget.contains(next)) return
              blurSave()
            }}>
            {(props.field.type === "User"
              ? props.members.map(member => ({ id: member.userId, name: member.displayName || member.username }))
              : props.field.choices.map(choice => ({ id: choice.id, name: choice.name }))
            ).map(option => {
              const selected = () => Array.isArray(draft()) ? draft() as string[] : []
              return <label class="check">
                <input type="checkbox" checked={selected().includes(option.id)} disabled={saving()}
                  onFocus={() => { if (!dirty()) setBaseVersion(props.item.version) }}
                  onChange={e => {
                    beginChange()
                    const current = selected()
                    setDraft(e.currentTarget.checked
                      ? [...new Set([...current, option.id])]
                      : current.filter(id => id !== option.id))
                  }} />
                <span>{option.name}</span>
              </label>
            })}
          </div>
        </Show>
        <Show when={["Text", "URL", "Number", "Date"].includes(props.field.type)}>
          <input class="drawer-property-input" aria-label={`属性 ${props.field.name}`}
            type={props.field.type === "Date" ? "date" : "text"}
            inputmode={props.field.type === "Number" ? "decimal" : undefined}
            value={String(draft())} disabled={saving()}
            onFocus={() => { if (!dirty()) setBaseVersion(props.item.version) }}
            onInput={e => { beginChange(); setDraft(e.currentTarget.value) }}
            onBlur={blurSave}
            onKeyDown={e => inputKeyDown(e)} />
        </Show>
        <Show when={error()}>
          <span class="cell-error" role="alert">{error()}
            <button type="button" class="btn btn-small" onClick={() => void save()}>重试</button>
          </span>
        </Show>
      </Show>
    </dd>
  </div>
}

export function DetailDrawer(props: {
  item: Item
  project: Project
  members: Member[]
  canWrite: boolean
  canPrevious?: boolean
  canNext?: boolean
  onNavigate?: (direction: -1 | 1) => void
  onClose: () => void
  onItemChange: (item: Item) => void
  canChangeLifecycle: boolean
  onToggleArchive: (item: Item) => Promise<void>
  canTrash: boolean
  onTrash: (item: Item) => Promise<void>
  onError: (message: string) => void
  onDraftChange?: (dirty: boolean) => void
}) {
  let closeRef: HTMLButtonElement | undefined
  const [titleDraft, setTitleDraft] = createSignal(props.item.title)
  const [titleDirty, setTitleDirty] = createSignal(false)
  const [titleBase, setTitleBase] = createSignal(props.item.version)
  const [titleSaving, setTitleSaving] = createSignal(false)
  const [titleError, setTitleError] = createSignal("")
  const [bodyEditing, setBodyEditing] = createSignal(false)
  const [bodyDraft, setBodyDraft] = createSignal(props.item.body)
  const [bodyBase, setBodyBase] = createSignal(props.item.version)
  const [bodySaving, setBodySaving] = createSignal(false)
  const [bodyError, setBodyError] = createSignal("")
  const [localError, setLocalError] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  const [conflict, setConflict] = createSignal<{ localText: string; current: Item; source: string } | null>(null)
  const [confirmReload, setConfirmReload] = createSignal(false)
  const [copyState, setCopyState] = createSignal("")
  const [resetToken, setResetToken] = createSignal(0)
  const [showMoreProps, setShowMoreProps] = createSignal(false)
  const [comments, setComments] = createSignal<Comment[]>([])
  const [activities, setActivities] = createSignal<Activity[]>([])
  const [runs, setRuns] = createSignal<ExternalRun[]>([])
  const [commentDraft, setCommentDraft] = createSignal("")
  const [commentError, setCommentError] = createSignal("")
  const [posting, setPosting] = createSignal(false)
  const [parentItem, setParentItem] = createSignal<Item>()
  const [propertyDirty, setPropertyDirty] = createSignal<Record<string, boolean>>({})
  let threadSeq = 0
  let postingGuard = false

  onSettled(() => { closeRef?.focus() })
  const hasBusinessDraft = () => titleDirty() || bodyEditing() || !!conflict() ||
    Object.values(propertyDirty()).some(Boolean)
  createEffect(hasBusinessDraft, dirty => { props.onDraftChange?.(dirty) })
  onCleanup(() => { props.onDraftChange?.(false) })

  let loadedItemId = ""
  createEffect(() => props.item.id, itemId => {
    if (itemId === loadedItemId) {
      void loadThread(itemId)
      return
    }
    loadedItemId = itemId
    setTitleDraft(props.item.title); setTitleDirty(false); setTitleBase(props.item.version)
    setTitleError(""); setBodyEditing(false); setBodyDraft(props.item.body)
    setBodyError(""); setBodyBase(props.item.version); setLocalError("")
    setConflict(null); setConfirmReload(false); setCopyState(""); setCommentError("")
    setResetToken(t => t + 1)
    void loadThread(itemId)
  })
  createEffect(() => props.item.title, title => {
    if (!titleDirty()) { setTitleDraft(title); setTitleBase(props.item.version) }
  })
  createEffect(() => props.item.body, body => {
    if (!bodyEditing()) { setBodyDraft(body); setBodyBase(props.item.version) }
  })
  createEffect(() => props.item.parentId ?? "", parentId => {
    if (!parentId) { setParentItem(undefined); return }
    void api.getItem(props.project.id, parentId).then(setParentItem).catch(() => setParentItem(undefined))
  })

  async function loadThread(itemId: string) {
    const token = ++threadSeq
    try {
      const [threadComments, threadActivities, threadRuns] = await Promise.all([
        api.listComments(props.project.id, itemId),
        api.listActivities(props.project.id, itemId),
        api.listItemRuns(props.project.id, itemId)
      ])
      if (token !== threadSeq) return
      setComments(threadComments)
      setActivities(threadActivities)
      setRuns(threadRuns)
    } catch {
      if (token === threadSeq) { setComments([]); setActivities([]); setRuns([]) }
    }
  }

  function onSaved(saved: Item) {
    props.onItemChange(saved)
  }

  function handleConflict(localText: string, current: Item, source: string) {
    setConflict({ localText, current, source })
    setCopyState("")
  }

  async function commitTitle() {
    if (!props.canWrite || !titleDirty() || titleSaving() || conflict()) return
    const value = titleDraft().trim()
    if (!value) { setTitleError("标题不能为空。"); return }
    setTitleSaving(true); setTitleError("")
    try {
      const saved = await api.updateItem(props.project.id, props.item.id, { title: value }, titleBase())
      setTitleDirty(false); setTitleBase(saved.version); setTitleDraft(saved.title)
      onSaved(saved)
    } catch (e) {
      if (e instanceof ApiError && e.status === 412 && e.current)
        handleConflict(titleDraft(), e.current as Item, "title")
      else {
        const message = errorMessage(e)
        setTitleError(message); props.onError(message)
      }
    } finally { setTitleSaving(false) }
  }

  function beginBodyEdit() {
    setBodyDraft(props.item.body)
    setBodyBase(props.item.version)
    setBodyError(""); setBodyEditing(true); setLocalError("")
  }

  async function saveBody() {
    if (!props.canWrite || bodySaving() || conflict()) return
    setBodySaving(true); setBodyError("")
    try {
      const saved = await api.updateItem(props.project.id, props.item.id, { body: bodyDraft() }, bodyBase())
      setBodyEditing(false); setBodyDraft(saved.body); setBodyBase(saved.version)
      onSaved(saved)
    } catch (e) {
      if (e instanceof ApiError && e.status === 412 && e.current)
        handleConflict(bodyDraft(), e.current as Item, "body")
      else {
        const message = errorMessage(e)
        setBodyError(message); props.onError(message)
      }
    } finally { setBodySaving(false) }
  }

  function reloadLatest() {
    const pending = conflict()
    if (!pending) return
    const current = pending.current
    setConfirmReload(false); setConflict(null); setCopyState("")
    setTitleDirty(false); setTitleError(""); setTitleDraft(current.title); setTitleBase(current.version)
    setBodyEditing(false); setBodyDraft(current.body); setBodyError(""); setBodyBase(current.version)
    setLocalError("")
    setResetToken(t => t + 1)
    onSaved(current)
    void loadThread(current.id)
  }

  async function copyLocal() {
    const text = conflict()?.localText ?? ""
    try {
      await navigator.clipboard.writeText(text)
      setCopyState("已复制本地输入")
    } catch { setCopyState("请手动复制本地草稿内容") }
  }

  async function toggleArchive() {
    if (!props.canChangeLifecycle || busy() || conflict()) return
    setBusy(true); setLocalError("")
    try {
      await props.onToggleArchive(props.item)
    } catch (e) {
      if (e instanceof ApiError && e.status === 412 && e.current) {
        handleConflict(`${props.item.isArchived ? "恢复" : "归档"}工作项`, e.current as Item, "archive")
      } else {
        const message = errorMessage(e)
        setLocalError(message); props.onError(message)
      }
    } finally { setBusy(false) }
  }

  async function postComment() {
    if (postingGuard || conflict()) return
    const body = commentDraft().trim()
    if (!body) return
    postingGuard = true; setPosting(true); setCommentError("")
    try {
      const saved = await api.addComment(props.project.id, props.item.id, body)
      setComments(old => [...old, saved])
      setCommentDraft("")
      await loadThread(props.item.id)
    } catch (err) {
      const message = errorMessage(err)
      setCommentError(message); props.onError(message)
    } finally {
      postingGuard = false; setPosting(false)
    }
  }

  function displayActivityValue(activity: Activity, value: unknown): string {
    if (value === null || value === undefined) return "未设置"
    const field = activity.fieldId ? props.project.fields.find(f => f.id === activity.fieldId) : undefined
    if (field && typeof value === "object" && "choiceId" in value)
      return displayFieldValue(field, value.choiceId, props.members)
    if (field && (typeof value !== "object" || Array.isArray(value)))
      return displayFieldValue(field, value, props.members)
    if (Array.isArray(value)) return value.map(String).join("、")
    if (typeof value === "object") return JSON.stringify(value)
    return String(value)
  }

  function activityTitle(activity: Activity): string {
    return activity.summary || activity.type
  }

  const activeFields = () => props.project.fields.filter(f => !f.disabled)
    .sort((a, b) => a.position - b.position)
  const commonFields = () => activeFields().slice(0, 3)
  const lowFields = () => activeFields().slice(3)
  const visibleFields = () => activeFields().filter(field => {
    if (commonFields().some(common => common.id === field.id)) return true
    if (hasValue(fieldValue(props.item, field.id))) return true
    return showMoreProps()
  })
  const hiddenLowCount = () => lowFields().filter(field => !hasValue(fieldValue(props.item, field.id))).length

  function onDrawerKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      if (confirmReload()) return
      e.preventDefault(); e.stopPropagation(); props.onClose()
      return
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      if (confirmReload() || conflict()) return
      if (bodyEditing()) { e.preventDefault(); e.stopPropagation(); void saveBody() }
      else if (titleDirty() && props.canWrite) { e.preventDefault(); e.stopPropagation(); void commitTitle() }
    }
  }

  return <div class="drawer-backdrop" onClick={e => { if (e.target === e.currentTarget) props.onClose() }}>
    <aside class="detail-drawer" role="dialog" aria-modal="true" aria-label="工作项详情"
      onKeyDown={onDrawerKeyDown}>
      <header class="drawer-head">
        <div class="drawer-title-block">
          <small>#{props.item.number}{props.item.isArchived ? " · 已归档" : ""}</small>
          <Show when={props.canWrite} fallback={<h2>{props.item.title}</h2>}>
            <input class="detail-title-input" aria-label="详情标题" value={titleDraft()}
              readonly={!!conflict()}
              onInput={e => {
                if (conflict()) return
                if (!titleDirty()) { setTitleBase(props.item.version); setTitleDirty(true) }
                setTitleDraft(e.currentTarget.value); setTitleError("")
              }}
              onBlur={() => void commitTitle()}
              onKeyDown={e => {
                if (e.key === "Escape") {
                  e.preventDefault(); e.stopPropagation()
                  if (!conflict()) { setTitleDraft(props.item.title); setTitleDirty(false); setTitleError("") }
                } else if (e.key === "Enter" && !isImeEvent(e)) {
                  e.preventDefault(); (e.currentTarget as HTMLInputElement).blur()
                }
              }} />
            <Show when={titleError()}>
              <span class="inline-error cell-error" role="alert">{titleError()}
                <button type="button" class="btn btn-small" onClick={() => void commitTitle()}>重试保存标题</button>
              </span>
            </Show>
          </Show>
        </div>
        <button type="button" class="btn btn-small" disabled={!props.canPrevious}
          onClick={() => props.onNavigate?.(-1)}>上一条</button>
        <button type="button" class="btn btn-small" disabled={!props.canNext}
          onClick={() => props.onNavigate?.(1)}>下一条</button>
        <button ref={el => { closeRef = el }} type="button" class="icon-btn" aria-label="关闭详情"
          onClick={() => props.onClose()}>{createElement(X)}</button>
      </header>
      <Show when={localError()}><p role="alert" class="inline-error">{localError()}</p></Show>
      <Show when={conflict()}>
        <section class="conflict-panel" role="alert" aria-label="版本冲突">
          <strong>工作项已被其他成员更新</strong>
          <p>本地输入已保留，已暂停自动提交。请复制输入后明确确认重新加载最新版本；不会自动覆盖或原地重提。</p>
          <pre class="conflict-local" aria-label="本地草稿" tabindex="0">{conflict()!.localText || "（无本地文本输入）"}</pre>
          <div class="row-actions">
            <button type="button" class="btn" onClick={() => void copyLocal()}>{createElement(Copy)}复制本地输入</button>
            <button type="button" class="btn btn-primary" onClick={() => setConfirmReload(true)}>
              重新加载最新内容
            </button>
          </div>
          <Show when={copyState()}><span class="hint" role="status">{copyState()}</span></Show>
        </section>
      </Show>
      <div class="drawer-layout">
        <div class="drawer-main">
          <Show when={parentItem()}>
            <p class="hint parent-hint">父工作项：#{parentItem()!.number} {parentItem()!.title}</p>
          </Show>
          <section class="drawer-body-section" aria-label="正文">
            <Show when={bodyEditing()} fallback={
              <Show when={props.item.body || props.canWrite} fallback={<p class="hint">暂无正文。</p>}>
                <Show when={props.item.body} fallback={<p class="hint">暂无正文。</p>}>
                  <div class="markdown" aria-label="正文预览" innerHTML={renderMarkdown(props.item.body)} />
                </Show>
              </Show>
            }>
              <div class="drawer-edit">
                <MarkdownEditor value={bodyDraft()} label="详情正文" rows={10}
                  onChange={setBodyDraft} busy={bodySaving()} submitLabel="保存正文"
                  onSubmit={saveBody} error={bodyError()} />
                <div class="row-actions">
                  <button type="button" class="btn" disabled={bodySaving()}
                    onClick={() => { setBodyEditing(false); setBodyDraft(props.item.body); setBodyError("") }}>
                    取消编辑
                  </button>
                </div>
              </div>
            </Show>
            <Show when={props.canWrite && !bodyEditing()}>
              <div class="row-actions">
                <button type="button" class="btn" onClick={beginBodyEdit}>{createElement(Pencil)}编辑正文</button>
                <Show when={props.canChangeLifecycle}>
                  <button type="button" class="btn" disabled={busy() || !!conflict()} onClick={() => void toggleArchive()}>
                    {createElement(props.item.isArchived ? ArchiveRestore : Archive)}
                    {props.item.isArchived ? "恢复工作项" : "归档工作项"}
                  </button>
                </Show>
                <Show when={props.canTrash && !props.item.parentId && !comments().length && !runs().length}>
                  <button type="button" class="btn" disabled={busy() || hasBusinessDraft()}
                    onClick={() => void props.onTrash(props.item)}>移到回收站</button>
                </Show>
              </div>
            </Show>
          </section>

          <section class="thread-section" aria-label="评论">
            <h3>{createElement(MessageSquare)}评论</h3>
            <Show when={comments().length > 0} fallback={<p class="hint">还没有评论。</p>}>
              <div class="comment-list">
                {comments().map(comment => <article class="comment-item" data-comment-id={comment.id}>
                  <header><strong>{comment.authorDisplayName}</strong>
                    <time>{new Date(comment.createdAt).toLocaleString()}</time></header>
                  <div class="markdown comment-body" innerHTML={renderMarkdown(comment.body)} />
                </article>)}
              </div>
            </Show>
            <Show when={props.canWrite} fallback={<p class="hint">只读角色可以查看评论，不能发表评论。</p>}>
              <form class="comment-form" onSubmit={e => { e.preventDefault(); void postComment() }}>
                <MarkdownEditor value={commentDraft()} label="发表评论" rows={3} placeholder="写下评论…"
                  onChange={setCommentDraft} busy={posting()} submitLabel="发表评论"
                  onSubmit={postComment} error={commentError()} />
              </form>
            </Show>
          </section>

          <section class="thread-section" aria-label="外部运行">
            <h3>{createElement(Play)}外部运行</h3>
            <Show when={runs().length > 0} fallback={<p class="hint">还没有外部运行记录。</p>}>
              <ol class="run-list">
                {runs().map(run => <li class="run-item" data-run-id={run.id} data-run-status={run.status}>
                  <div class="run-head">
                    <strong>{run.source}</strong>
                    <span class={`run-status run-status-${run.status}`}>{run.status}</span>
                    <time>{new Date(run.receivedAt).toLocaleString()}</time>
                  </div>
                  <p class="run-ref">运行标识：<code>{run.externalRunId}</code></p>
                  <p class="run-ref">运行引用：<Show when={run.reference && /^https?:\/\//i.test(run.reference)}
                    fallback={<span>{run.reference ?? run.externalRunId}</span>}>
                    <a href={run.reference!} target="_blank" rel="noopener noreferrer" class="link">{run.reference}</a>
                  </Show></p>
                  <Show when={run.summary}><p class="run-summary">{run.summary}</p></Show>
                  <Show when={run.result !== null && run.result !== undefined}>
                    <pre class="run-result">{JSON.stringify(run.result, null, 2)}</pre>
                  </Show>
                </li>)}
              </ol>
            </Show>
          </section>

          <section class="thread-section" aria-label="活动">
            <details><summary>活动记录（{activities().length}）</summary>
              <Show when={activities().length > 0} fallback={<p class="hint">还没有活动记录。</p>}>
                <ol class="activity-list">
                  {activities().map(activity => <li class="activity-item" data-activity-type={activity.type}>
                    <div class="activity-head">
                      <strong>{activity.actorDisplayName}</strong>
                      <time>{new Date(activity.createdAt).toLocaleString()}</time>
                    </div>
                    <p>{activityTitle(activity)}</p>
                    <Show when={activity.oldValue !== null || activity.newValue !== null}>
                      <p class="activity-diff">
                        <span>旧值：{displayActivityValue(activity, activity.oldValue)}</span>
                        <span>新值：{displayActivityValue(activity, activity.newValue)}</span>
                      </p>
                    </Show>
                  </li>)}
                </ol>
              </Show>
            </details>
          </section>
        </div>

        <aside class="drawer-properties" aria-label="属性">
          <h3>属性</h3>
          <dl class="drawer-values">
            <For each={visibleFields()}>{field => <PropertyRow
              projectId={props.project.id} item={props.item} field={field} members={props.members}
              canWrite={props.canWrite} conflictActive={() => !!conflict()} resetToken={resetToken}
              onSaved={onSaved}
              onConflict={(localText, current) => handleConflict(localText, current, field.id)}
              onError={message => { setLocalError(message); props.onError(message) }}
              onDirtyChange={dirty => setPropertyDirty(old => ({ ...old, [field.id]: dirty }))} />}</For>
          </dl>
          <Show when={hiddenLowCount() > 0 || showMoreProps()}>
            <button type="button" class="btn btn-small more-props-btn" aria-label="更多属性"
              onClick={() => setShowMoreProps(v => !v)}>
              {showMoreProps() ? "收起更多属性" : `显示更多属性（${hiddenLowCount()}）`}
            </button>
          </Show>
        </aside>
      </div>

      <Show when={confirmReload()}>
        <ConfirmDialog title="重新加载最新内容"
          message="重新加载将放弃本地尚未提交的输入，并读取服务器上的最新版本。"
          confirmLabel="放弃输入并重新加载" cancelLabel="继续编辑" danger
          onCancel={() => setConfirmReload(false)} onConfirm={reloadLatest} />
      </Show>
    </aside>
  </div>
}
