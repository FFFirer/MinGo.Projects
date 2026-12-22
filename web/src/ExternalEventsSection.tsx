import { For, Show, createEffect, createSignal } from "solid-js"
import { Plus, RefreshCw, Trash2, createElement } from "lucide"
import {
  api, errorMessage, type ExternalEvent, type ExternalRun, type Integration, type IssueLabelMapping,
  type Project, type WebhookDelivery, type WebhookEndpoint
} from "./api"
import { Spinner, notify } from "./ui"

function mappingFrom(integration: Integration | undefined): {
  title: boolean; body: boolean; labels: IssueLabelMapping[]
} {
  const raw = integration?.mapping as { title?: unknown; body?: unknown; labels?: unknown } | undefined
  const labels = Array.isArray(raw?.labels)
    ? raw!.labels.filter((item): item is IssueLabelMapping =>
      !!item && typeof item === "object" &&
      typeof (item as IssueLabelMapping).label === "string" &&
      typeof (item as IssueLabelMapping).fieldId === "string" &&
      typeof (item as IssueLabelMapping).choiceId === "string")
    : []
  return { title: raw?.title !== false, body: raw?.body === true, labels }
}

export function ExternalEventsSection(props: {
  projectId: string
  project: Project
  canManage: boolean
}) {
  const [integrations, setIntegrations] = createSignal<Integration[]>([])
  const [endpoints, setEndpoints] = createSignal<WebhookEndpoint[]>([])
  const [deliveries, setDeliveries] = createSignal<WebhookDelivery[]>([])
  const [events, setEvents] = createSignal<ExternalEvent[]>([])
  const [runs, setRuns] = createSignal<ExternalRun[]>([])
  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal("")
  const [busy, setBusy] = createSignal(false)

  const [source, setSource] = createSignal("github")
  const [secret, setSecret] = createSignal("")
  const [enabled, setEnabled] = createSignal(true)
  const [mapTitle, setMapTitle] = createSignal(true)
  const [mapBody, setMapBody] = createSignal(false)
  const [labelMappings, setLabelMappings] = createSignal<IssueLabelMapping[]>([])
  const [newLabel, setNewLabel] = createSignal("")
  const [newFieldId, setNewFieldId] = createSignal("")
  const [newChoiceId, setNewChoiceId] = createSignal("")

  const [endpointName, setEndpointName] = createSignal("")
  const [endpointUrl, setEndpointUrl] = createSignal("")
  const [endpointSecret, setEndpointSecret] = createSignal("")

  const selectFields = () => props.project.fields
    .filter(field => !field.disabled && (field.type === "SingleSelect" || field.type === "MultiSelect"))
  const selectedField = () => selectFields().find(field => field.id === newFieldId())
  const fieldName = (fieldId: string) => props.project.fields.find(field => field.id === fieldId)?.name ?? fieldId
  const choiceName = (fieldId: string, choiceId: string) => {
    const field = props.project.fields.find(item => item.id === fieldId)
    return field?.choices.find(choice => choice.id === choiceId)?.name ?? choiceId
  }

  async function refresh() {
    setLoading(true); setError("")
    try {
      const [eventList, runList, deliveryList, integrationList, endpointList] = await Promise.all([
        api.listExternalEvents(props.projectId),
        api.listProjectRuns(props.projectId),
        api.listWebhookDeliveries(props.projectId),
        props.canManage ? api.listIntegrations(props.projectId) : Promise.resolve([] as Integration[]),
        props.canManage ? api.listWebhookEndpoints(props.projectId) : Promise.resolve([] as WebhookEndpoint[])
      ])
      setEvents(eventList); setRuns(runList); setDeliveries(deliveryList)
      setIntegrations(integrationList); setEndpoints(endpointList)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  createEffect(() => props.projectId, () => { void refresh() })
  createEffect(() => props.canManage, () => { void refresh() })

  function editIntegration(integration: Integration) {
    setSource(integration.source)
    setSecret("")
    setEnabled(integration.enabled)
    const mapping = mappingFrom(integration)
    setMapTitle(mapping.title); setMapBody(mapping.body); setLabelMappings(mapping.labels)
    setError("")
  }

  function loadDefaultsForSource(value: string) {
    setSource(value)
    const existing = integrations().find(item => item.source === value.trim().toLowerCase())
    if (existing) editIntegration(existing)
    else if (value.trim().toLowerCase() === "github") {
      setMapTitle(true); setMapBody(false); setLabelMappings([]); setEnabled(true)
    }
  }

  async function saveIntegration(e: SubmitEvent) {
    e.preventDefault()
    if (!props.canManage || busy()) return
    const key = source().trim()
    if (!key) { setError("请填写外部事件来源。"); return }
    setBusy(true); setError("")
    try {
      const mapping = key.toLowerCase() === "github"
        ? { title: mapTitle(), body: mapBody(), labels: labelMappings() }
        : undefined
      await api.saveIntegration(props.projectId, key, {
        secret: secret().trim() || undefined,
        enabled: enabled(),
        mapping
      })
      setSecret("")
      await refresh()
      notify("外部事件来源已保存")
    } catch (err) { setError(errorMessage(err)) }
    finally { setBusy(false) }
  }

  async function deleteIntegration(item: Integration) {
    if (!props.canManage || busy()) return
    setBusy(true); setError("")
    try {
      await api.deleteIntegration(props.projectId, item.source)
      await refresh()
      notify("外部事件来源已删除")
    } catch (err) { setError(errorMessage(err)) }
    finally { setBusy(false) }
  }

  function addLabelMapping() {
    const label = newLabel().trim()
    const fieldId = newFieldId() || selectFields()[0]?.id || ""
    const field = props.project.fields.find(item => item.id === fieldId)
    const choiceId = newChoiceId() || field?.choices[0]?.id || ""
    if (!label || !fieldId || !choiceId) { setError("请填写标签名称并选择字段与选项。"); return }
    if (labelMappings().some(item => item.label.toLowerCase() === label.toLowerCase())) {
      setError("该标签映射已存在。"); return
    }
    setLabelMappings(old => [...old, { label, fieldId, choiceId }])
    setNewLabel(""); setError("")
  }

  async function createEndpoint(e: SubmitEvent) {
    e.preventDefault()
    if (!props.canManage || busy()) return
    const name = endpointName().trim(), url = endpointUrl().trim()
    if (!name || !url) { setError("请填写投递端点名称与地址。"); return }
    setBusy(true); setError("")
    try {
      await api.createWebhookEndpoint(props.projectId, {
        name, url, secret: endpointSecret().trim() || undefined
      })
      setEndpointName(""); setEndpointUrl(""); setEndpointSecret("")
      await refresh()
      notify("投递端点已添加")
    } catch (err) { setError(errorMessage(err)) }
    finally { setBusy(false) }
  }

  async function toggleEndpoint(endpoint: WebhookEndpoint) {
    if (!props.canManage || busy()) return
    setBusy(true); setError("")
    try {
      await api.updateWebhookEndpoint(props.projectId, endpoint.id, { enabled: !endpoint.enabled })
      await refresh()
    } catch (err) { setError(errorMessage(err)) }
    finally { setBusy(false) }
  }

  async function deleteEndpoint(endpoint: WebhookEndpoint) {
    if (!props.canManage || busy()) return
    setBusy(true); setError("")
    try {
      await api.deleteWebhookEndpoint(props.projectId, endpoint.id)
      await refresh()
      notify("投递端点已删除")
    } catch (err) { setError(errorMessage(err)) }
    finally { setBusy(false) }
  }

  async function retryDelivery(delivery: WebhookDelivery) {
    if (!props.canManage || busy()) return
    setBusy(true); setError("")
    try {
      await api.retryWebhookDelivery(props.projectId, delivery.id)
      await refresh()
      notify("已重新排队投递")
    } catch (err) { setError(errorMessage(err)) }
    finally { setBusy(false) }
  }

  return <div class="external-events">
    <section class="settings-section" aria-label="外部事件来源">
      <div class="section-head">
        <h2>外部事件</h2>
        <button type="button" class="btn btn-small" disabled={loading()} onClick={() => void refresh()}>
          {createElement(RefreshCw)}刷新
        </button>
      </div>
      <p class="hint">
        签名 Webhook 按项目与来源验证时间窗、签名和来源链；重复事件按事件 ID 去重，外部 Issue 显式映射到字段，外部运行只追加记录，不会自动修改工作项状态。
      </p>
      <Show when={error()}><p class="inline-error" role="alert">{error()}</p></Show>
      <Show when={!props.canManage}>
        <p class="hint">仅项目 Owner 可以配置来源、映射和投递端点；成员可以查看投递结果、入站事件与外部运行。</p>
      </Show>
      <Show when={props.canManage}>
        <Show when={integrations().length > 0} fallback={<p class="hint">尚未配置入站来源。</p>}>
          <div class="integration-list">
            <For each={integrations()}>{item => <article class="integration-card" data-integration-source={item.source}>
              <header>
                <strong>{item.source}</strong>
                <span class={["badge", item.enabled ? "" : "muted-badge"]}>{item.enabled ? "启用" : "停用"}</span>
              </header>
              <code class="integration-path">{item.webhookPath}</code>
              <span class="hint">密钥：<code>{item.secret}</code></span>
              <div class="row-actions">
                <button type="button" class="btn btn-small" onClick={() => editIntegration(item)}>编辑来源</button>
                <button type="button" class="btn btn-small btn-danger" aria-label={`删除来源 ${item.source}`}
                  disabled={busy()} onClick={() => void deleteIntegration(item)}>
                  {createElement(Trash2)}删除
                </button>
              </div>
            </article>}</For>
          </div>
        </Show>
        <form class="integration-form" onSubmit={e => void saveIntegration(e)}>
          <h3>保存入站来源</h3>
          <div class="field-add-grid">
            <label class="field-label">来源标识
              <input aria-label="集成来源" placeholder="github 或 execution" value={source()}
                onInput={e => loadDefaultsForSource(e.currentTarget.value)} />
            </label>
            <label class="field-label">签名密钥
              <input aria-label="集成密钥" placeholder="留空则生成或保留原密钥" value={secret()}
                onInput={e => setSecret(e.currentTarget.value)} />
            </label>
            <label class="check integration-enabled">
              <input type="checkbox" aria-label="启用来源" checked={enabled()}
                onChange={e => setEnabled(e.currentTarget.checked)} />
              <span>启用</span>
            </label>
          </div>
          <Show when={source().trim().toLowerCase() === "github"}>
            <div class="mapping-editor">
              <h4>GitHub Issue 显式映射</h4>
              <label class="check">
                <input type="checkbox" aria-label="映射标题" checked={mapTitle()}
                  onChange={e => setMapTitle(e.currentTarget.checked)} />
                <span>更新标题</span>
              </label>
              <label class="check">
                <input type="checkbox" aria-label="映射正文" checked={mapBody()}
                  onChange={e => setMapBody(e.currentTarget.checked)} />
                <span>更新正文</span>
              </label>
              <Show when={labelMappings().length > 0} fallback={<p class="hint">还没有标签到单选/多选字段的映射。</p>}>
                <ul class="mapping-list">
                  <For each={labelMappings()}>{mapping => <li>
                    <span class="badge">{mapping.label}</span>
                    <span>{fieldName(mapping.fieldId)} → {choiceName(mapping.fieldId, mapping.choiceId)}</span>
                    <button type="button" class="icon-btn" aria-label={`移除标签映射 ${mapping.label}`}
                      onClick={() => setLabelMappings(old => old.filter(item => item.label !== mapping.label))}>
                      {createElement(Trash2)}
                    </button>
                  </li>}</For>
                </ul>
              </Show>
              <div class="mapping-add">
                <input aria-label="标签名称" placeholder="标签名称" value={newLabel()}
                  onInput={e => setNewLabel(e.currentTarget.value)} />
                <select aria-label="标签字段" value={newFieldId() || selectFields()[0]?.id || ""}
                  onChange={e => { setNewFieldId(e.currentTarget.value); setNewChoiceId("") }}>
                  {selectFields().map(field => <option value={field.id}>{field.name}</option>)}
                </select>
                <select aria-label="标签选项"
                  value={newChoiceId() || selectedField()?.choices[0]?.id || ""}
                  onChange={e => setNewChoiceId(e.currentTarget.value)}>
                  {(selectedField() ?? selectFields()[0])?.choices.map(choice =>
                    <option value={choice.id}>{choice.name}</option>) ?? <option value="">无选项</option>}
                </select>
                <button type="button" class="btn btn-small" onClick={addLabelMapping}>
                  {createElement(Plus)}添加标签映射
                </button>
              </div>
            </div>
          </Show>
          <div class="row-actions">
            <button type="submit" class="btn btn-primary" disabled={busy()}>保存来源配置</button>
            <Show when={busy()}><Spinner label="正在保存" small /></Show>
          </div>
        </form>

        <div class="endpoint-manager">
          <h3>出站 Webhook 投递目标</h3>
          <Show when={endpoints().length > 0} fallback={<p class="hint">尚未配置投递目标。</p>}>
            <div class="endpoint-list">
              <For each={endpoints()}>{endpoint => <article class="endpoint-row" data-endpoint-id={endpoint.id}>
                <div class="endpoint-info">
                  <strong>{endpoint.name}</strong>
                  <code>{endpoint.url}</code>
                  <span class="hint">密钥：<code>{endpoint.secret}</code></span>
                </div>
                <div class="row-actions">
                  <button type="button" class="btn btn-small" disabled={busy()}
                    aria-label={`${endpoint.enabled ? "停用" : "启用"}投递端点 ${endpoint.name}`}
                    onClick={() => void toggleEndpoint(endpoint)}>
                    {endpoint.enabled ? "停用" : "启用"}
                  </button>
                  <button type="button" class="icon-btn" aria-label={`删除投递端点 ${endpoint.name}`}
                    disabled={busy()} onClick={() => void deleteEndpoint(endpoint)}>
                    {createElement(Trash2)}
                  </button>
                </div>
              </article>}</For>
            </div>
          </Show>
          <form class="row-actions endpoint-form" onSubmit={e => void createEndpoint(e)}>
            <input class="grow" aria-label="投递端点名称" placeholder="名称" value={endpointName()}
              onInput={e => setEndpointName(e.currentTarget.value)} />
            <input class="grow" aria-label="投递端点地址" placeholder="https://example.com/webhook"
              value={endpointUrl()} onInput={e => setEndpointUrl(e.currentTarget.value)} />
            <input aria-label="投递端点密钥" placeholder="密钥（可选）" value={endpointSecret()}
              onInput={e => setEndpointSecret(e.currentTarget.value)} />
            <button type="submit" class="btn btn-small" disabled={busy()}>
              {createElement(Plus)}添加投递端点
            </button>
          </form>
        </div>
      </Show>

      <Show when={!loading()} fallback={<div class="loading-panel"><Spinner label="正在加载外部事件" /><p>正在加载外部事件…</p></div>}>
        <div class="external-lists">
          <section class="external-list" aria-label="投递记录">
            <h3>投递记录（{deliveries().length}）</h3>
            <Show when={deliveries().length > 0} fallback={<p class="hint">还没有出站投递记录。</p>}>
              <For each={deliveries()}>{delivery => <article class="delivery-row" data-delivery-id={delivery.id}
                data-delivery-status={delivery.status}>
                <header>
                  <strong>{delivery.endpointName}</strong>
                  <span class={`delivery-status delivery-status-${delivery.status}`}>{delivery.status}</span>
                  <span class="hint">{delivery.eventType}</span>
                </header>
                <p class="hint">
                  尝试 {delivery.attemptCount}/{delivery.maxAttempts}
                  {delivery.lastStatusCode ? ` · HTTP ${delivery.lastStatusCode}` : ""}
                  {delivery.lastError ? ` · ${delivery.lastError}` : ""}
                </p>
                <Show when={delivery.status === "failed" && props.canManage}>
                  <button type="button" class="btn btn-small" disabled={busy()}
                    aria-label={`重试投递 ${delivery.endpointName}`}
                    onClick={() => void retryDelivery(delivery)}>
                    {createElement(RefreshCw)}重试投递
                  </button>
                </Show>
                <Show when={delivery.attemptHistory.length > 0}>
                  <details>
                    <summary>尝试历史（{delivery.attemptHistory.length}）</summary>
                    <ol class="attempt-list">
                      {delivery.attemptHistory.map(attempt => <li data-attempt={attempt.attempt}>
                        第 {attempt.attempt} 次：{attempt.success ? "成功" : "失败"}
                        {attempt.statusCode ? ` · HTTP ${attempt.statusCode}` : ""}
                        {attempt.error ? ` · ${attempt.error}` : ""}
                      </li>)}
                    </ol>
                  </details>
                </Show>
              </article>}</For>
            </Show>
          </section>

          <section class="external-list" aria-label="入站事件">
            <h3>入站事件（{events().length}）</h3>
            <Show when={events().length > 0} fallback={<p class="hint">还没有入站事件。</p>}>
              <For each={events()}>{event => <article class="event-row" data-event-id={event.id}>
                <header>
                  <strong>{event.source}</strong>
                  <span class="badge">{event.outcome}</span>
                  <code>{event.externalEventId}</code>
                </header>
                <p class="hint">
                  {event.type} · 来源链：{event.sourceChain.length ? event.sourceChain.join(" → ") : "无"}
                </p>
              </article>}</For>
            </Show>
          </section>

          <section class="external-list" aria-label="外部运行">
            <h3>外部运行（{runs().length}）</h3>
            <Show when={runs().length > 0} fallback={<p class="hint">还没有外部运行记录。</p>}>
              <For each={runs()}>{run => <article class="run-row" data-run-id={run.id}>
                <header>
                  <strong>{run.workItemTitle}</strong>
                  <span class={`run-status run-status-${run.status}`}>{run.status}</span>
                  <span class="hint">{run.source}</span>
                </header>
                <p class="hint">运行引用：{run.reference ?? run.externalRunId}</p>
                <Show when={run.summary}><p>{run.summary}</p></Show>
              </article>}</For>
            </Show>
          </section>
        </div>
      </Show>
    </section>
  </div>
}
