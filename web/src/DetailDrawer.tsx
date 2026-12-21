import { Show, createEffect, createSignal, onSettled } from "solid-js"
import { Archive, ArchiveRestore, MessageSquare, Pencil, Save, Send, X, createElement } from "lucide"
import {
  api, ApiError, errorMessage,
  type Activity, type Comment, type Item, type Member, type Project
} from "./api"
import { renderMarkdown } from "./markdown"
import { displayFieldValue, fieldValue } from "./query"

type Conflict = { localTitle: string; localBody: string; current: Item }

export function DetailDrawer(props: {
  item: Item
  project: Project
  members: Member[]
  canWrite: boolean
  onClose: () => void
  onItemChange: (item: Item) => void
  onError: (message: string) => void
}) {
  let closeRef: HTMLButtonElement | undefined
  const [editing, setEditing] = createSignal(false)
  const [titleDraft, setTitleDraft] = createSignal("")
  const [bodyDraft, setBodyDraft] = createSignal("")
  const [editVersion, setEditVersion] = createSignal(1)
  const [busy, setBusy] = createSignal(false)
  const [localError, setLocalError] = createSignal("")
  const [conflict, setConflict] = createSignal<Conflict | null>(null)
  const [comments, setComments] = createSignal<Comment[]>([])
  const [activities, setActivities] = createSignal<Activity[]>([])
  const [commentDraft, setCommentDraft] = createSignal("")
  const [posting, setPosting] = createSignal(false)
  const [parentItem, setParentItem] = createSignal<Item>()

  let threadSeq = 0
  let postingGuard = false

  onSettled(() => { closeRef?.focus() })

  createEffect(() => props.item.id, itemId => {
    void loadThread(itemId)
  })
  createEffect(() => props.item.parentId ?? "", parentId => {
    if (!parentId) { setParentItem(undefined); return }
    void api.getItem(props.project.id, parentId).then(setParentItem).catch(() => setParentItem(undefined))
  })

  async function loadThread(itemId: string) {
    const token = ++threadSeq
    try {
      const [threadComments, threadActivities] = await Promise.all([
        api.listComments(props.project.id, itemId),
        api.listActivities(props.project.id, itemId)
      ])
      if (token !== threadSeq) return
      setComments(threadComments)
      setActivities(threadActivities)
    } catch {
      if (token === threadSeq) { setComments([]); setActivities([]) }
    }
  }

  function beginEdit() {
    setTitleDraft(props.item.title)
    setBodyDraft(props.item.body)
    setEditVersion(props.item.version)
    setConflict(null)
    setLocalError("")
    setEditing(true)
  }

  async function save() {
    setBusy(true); setLocalError("")
    try {
      const saved = await api.updateItem(props.project.id, props.item.id, {
        title: titleDraft(), body: bodyDraft()
      }, editVersion())
      setConflict(null)
      setEditing(false)
      props.onItemChange(saved)
      await loadThread(saved.id)
    } catch (e) {
      if (e instanceof ApiError && e.status === 412 && e.detail) {
        setConflict({
          localTitle: titleDraft(), localBody: bodyDraft(), current: e.detail as Item
        })
      } else {
        const message = errorMessage(e)
        setLocalError(message)
        props.onError(message)
      }
    } finally { setBusy(false) }
  }

  async function discardConflict() {
    const current = conflict()?.current
    if (!current) return
    setConflict(null); setEditing(false); setLocalError("")
    props.onItemChange(current)
    await loadThread(current.id)
  }

  async function confirmOverwrite() {
    const pending = conflict()
    if (!pending) return
    setBusy(true); setLocalError("")
    try {
      const saved = await api.updateItem(props.project.id, props.item.id, {
        title: pending.localTitle, body: pending.localBody
      }, pending.current.version)
      setConflict(null); setEditing(false)
      props.onItemChange(saved)
      await loadThread(saved.id)
    } catch (e) {
      if (e instanceof ApiError && e.status === 412 && e.detail) {
        setConflict({ ...pending, current: e.detail as Item })
      } else {
        const message = errorMessage(e)
        setLocalError(message); props.onError(message)
      }
    } finally { setBusy(false) }
  }

  async function toggleArchive() {
    setBusy(true); setLocalError("")
    try {
      const saved = await api.archiveItem(props.project.id, props.item.id, !props.item.isArchived, props.item.version)
      props.onItemChange(saved)
    } catch (e) {
      const message = errorMessage(e)
      setLocalError(message)
      props.onError(message)
    } finally { setBusy(false) }
  }

  async function postComment(e: SubmitEvent) {
    e.preventDefault()
    if (postingGuard) return
    const body = commentDraft().trim()
    if (!body) return
    postingGuard = true; setPosting(true); setLocalError("")
    try {
      const saved = await api.addComment(props.project.id, props.item.id, body)
      setComments(old => [...old, saved])
      setCommentDraft("")
      await loadThread(props.item.id)
    } catch (err) {
      const message = errorMessage(err)
      setLocalError(message); props.onError(message)
    } finally {
      postingGuard = false; setPosting(false)
    }
  }

  function displayActivityValue(activity: Activity, value: unknown): string {
    if (value === null || value === undefined) return "未设置"
    const field = activity.fieldId ? props.project.fields.find(f => f.id === activity.fieldId) : undefined
    if (field && typeof value === "object" && "choiceId" in value) {
      return displayFieldValue(field, value.choiceId, props.members)
    }
    if (field && (typeof value !== "object" || Array.isArray(value))) return displayFieldValue(field, value, props.members)
    if (Array.isArray(value)) return value.map(String).join("、")
    if (typeof value === "object") return JSON.stringify(value)
    return String(value)
  }

  function activityTitle(activity: Activity): string {
    if (activity.summary) return activity.summary
    return activity.type
  }

  return <div class="drawer-backdrop" onClick={e => { if (e.target === e.currentTarget) props.onClose() }}>
    <aside class="detail-drawer" role="dialog" aria-modal="true" aria-label="工作项详情"
      onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); props.onClose() } }}>
      <header class="drawer-head">
        <div>
          <small>#{props.item.number}{props.item.isArchived ? " · 已归档" : ""}</small>
          <h2>{props.item.title}</h2>
        </div>
        <button ref={closeRef} type="button" class="icon-btn" aria-label="关闭详情"
          onClick={() => props.onClose()}>{createElement(X)}</button>
      </header>
      {localError() && <p role="alert" class="inline-error">{localError()}</p>}
      <Show when={parentItem()}>
        <p class="hint parent-hint">父工作项：#{parentItem()!.number} {parentItem()!.title}</p>
      </Show>
      <Show when={editing()}>
        <div class="drawer-edit">
          <label class="field-label">标题
            <input aria-label="详情标题" value={titleDraft()}
              onInput={e => setTitleDraft(e.currentTarget.value)} />
          </label>
          <label class="field-label">正文（Markdown）
            <textarea aria-label="详情正文" rows="10" value={bodyDraft()}
              onInput={e => setBodyDraft(e.currentTarget.value)} />
          </label>
          <Show when={conflict()}>
            <section class="conflict-panel" role="alert" aria-label="版本冲突">
              <strong>工作项已被其他成员更新，请选择保留内容</strong>
              <div class="conflict-grid">
                <div>
                  <h4>本地草稿</h4>
                  <p class="conflict-title">{conflict()!.localTitle}</p>
                  <pre class="conflict-body">{conflict()!.localBody}</pre>
                </div>
                <div>
                  <h4>当前服务器值（版本 {conflict()!.current.version}）</h4>
                  <p class="conflict-title">{conflict()!.current.title}</p>
                  <pre class="conflict-body">{conflict()!.current.body}</pre>
                </div>
              </div>
              <div class="row-actions">
                <button type="button" class="btn" disabled={busy()} onClick={() => void discardConflict()}>
                  放弃本地并载入当前值
                </button>
                <button type="button" class="btn btn-primary" disabled={busy()} onClick={() => void confirmOverwrite()}>
                  确认覆盖
                </button>
              </div>
            </section>
          </Show>
          <div class="row-actions">
            <button type="button" class="btn btn-primary" disabled={busy() || !!conflict()} onClick={() => void save()}>
              {createElement(Save)}保存
            </button>
            <button type="button" disabled={busy()} onClick={() => { setEditing(false); setConflict(null) }}>取消</button>
          </div>
        </div>
      </Show>
      <Show when={!editing()}>
        <div class="drawer-body">
          <Show when={props.item.body}>
            <div class="markdown" aria-label="正文预览" innerHTML={renderMarkdown(props.item.body!)} />
          </Show>
          <section class="drawer-values">
            {props.project.fields.filter(f => !f.disabled).map(f => <div class="drawer-value">
              <dt>{f.name}</dt>
              <dd>{displayFieldValue(f, fieldValue(props.item, f.id), props.members)}</dd>
            </div>)}
          </section>
          <div class="row-actions">
            <Show when={props.canWrite}>
              <button type="button" class="btn" onClick={beginEdit}>{createElement(Pencil)}编辑详情</button>
              <button type="button" class="btn" disabled={busy()} onClick={() => void toggleArchive()}>
                {createElement(props.item.isArchived ? ArchiveRestore : Archive)}
                {props.item.isArchived ? "恢复工作项" : "归档工作项"}
              </button>
            </Show>
          </div>

          <section class="thread-section" aria-label="评论">
            <h3>{createElement(MessageSquare)}评论</h3>
            <Show when={comments().length > 0} fallback={<p class="hint">还没有评论。</p>}>
              <div class="comment-list">
                {comments().map(comment => <article class="comment-item" data-comment-id={comment.id}>
                  <header><strong>{comment.authorDisplayName}</strong>
                    <time>{new Date(comment.createdAt).toLocaleString()}</time></header>
                  <p>{comment.body}</p>
                </article>)}
              </div>
            </Show>
            <Show when={props.canWrite} fallback={<p class="hint">只读角色可以查看评论，不能发表评论。</p>}>
              <form class="comment-form" onSubmit={e => void postComment(e)}>
                <textarea aria-label="发表评论" rows="3" placeholder="写下评论…" value={commentDraft()}
                  onInput={e => setCommentDraft(e.currentTarget.value)} />
                <button type="submit" class="btn btn-primary" disabled={posting()}>
                  {createElement(Send)}发表评论
                </button>
              </form>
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
      </Show>
    </aside>
  </div>
}
