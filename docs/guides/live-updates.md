# 多端一致性使用说明

对应变更 [3C 多端一致性](../../openspec/changes/archive/2026-12-19-p3c-live-updates/proposal.md)、需求 R10，以及 [P0-19 版本冲突与草稿保护](../../openspec/changes/archive/2026-12-22-p5-p0-conflict-reload/proposal.md)。P1 已提供写入版本和 412/428；P0-19 将旧版冲突比较与确认重提替换为保留输入、复制草稿和手动重新加载。

## 保留输入并提示重新加载

- 所有工作项写入仍使用 `If-Match`。版本过期返回 412 `version_conflict`，并通过 `current` 附带授权范围内的服务器当前工作项快照（含最新 `version`、标题、正文、字段值）：
  ```json
  { "type": "urn:mingo:problem:version_conflict", "title": "Precondition Failed", "status": 412, "instance": "/api/v1/projects/PROJECT/items/ITEM", "code": "version_conflict", "traceId": "request-trace", "current": { "id": "...", "version": 3, "body": "当前值" } }
  ```
- 412 不会覆盖服务器数据。客户端不再展示左右比较面板，也不提供“确认覆盖”或自动使用 `current.version` 原地重提。
- 详情标题、正文、属性或表格行内编辑收到 412 时保留本地草稿并暂停自动提交。详情顶部显示“版本冲突”提示和可复制的本地草稿文本，提供“复制本地输入”与“重新加载最新内容”；点击重新加载需在确认框选择“放弃输入并重新加载”后才读取最新版本。取消确认可继续保留/复制草稿。
- 非 412 保存失败同样保留草稿并就地显示错误，可在修正后点击重试；表格行内编辑按 Esc 仅取消本地草稿。

## 项目 SSE 订阅

接口：`GET /api/v1/projects/{projectId}/events`，返回 `text/event-stream`，需要 Viewer+ 及当前项目成员身份。

- 提交成功后推送提示事件，不包含完整业务数据：`item.changed`（含 `itemId`、`version`）、`project.changed`、`member.changed`；连接建立时先发送 `: connected` 注释。
- 事件只作为刷新提示，客户端按当前权限重新查询并合并视图；自己的写入事件也会触发刷新，但不会改变正在编辑的本地草稿。
- 项目成员被移除后，服务端检测到成员事件/下一次循环时发送 `access.revoked` 并关闭连接。移除后再次连接返回 404，无法重新订阅或读取项目资源。
- 前端 `Workspace` 为当前项目建立 `EventSource`；收到 `access.revoked` 时关闭连接、清空缓存、关闭已打开的详情抽屉、提示权限移除并返回项目列表；`member.changed` 会刷新成员列表和当前角色。

## 重连同步与草稿保护

- 断网或连接错误时浏览器 `EventSource` 自动重连，界面显示“实时连接中断，正在重连，重连后将同步最新数据…”。
- 重连成功（`onopen`）后执行一次完整重查，并刷新已打开详情的最新工作项版本；看板/表格与服务端保持一致。
- 未提交的表格草稿、详情标题/正文/属性草稿保存在组件本地状态中，不会被重连刷新覆盖；提交时仍以开始编辑时的版本做 `If-Match` 校验，若服务器已变化会进入上述保留输入并重新加载流程。
- 权限被移除或会话失效（401）时客户端停止重连、关闭详情与事件连接，不再展示项目缓存。
