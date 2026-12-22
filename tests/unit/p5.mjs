import assert from "node:assert/strict"
import { renderMarkdown } from "../../web/src/markdown.ts"
import { normalizeConfig, queryFromConfig, replaceFieldEverywhere, timelinePlacement, defaultTimelineFields, timelineRange } from "../../web/src/query.ts"

// P0-15 Markdown rendering: safe, formatted and read-only task lists.
const rendered = renderMarkdown([
  "# 标题一",
  "**加粗** 和 *斜体*",
  "> 引用内容",
  "- 无序项",
  "1. 有序项",
  "- [x] 已完成",
  "- [ ] 未完成",
  "| 列一 | 列二 |",
  "| --- | --- |",
  "| 值一 | 值二 |",
  "```js",
  "const answer = 42 // <script>alert(1)</script>",
  "```",
  "[安全链接](https://example.com/a?b=1&c=2)",
  "[危险链接](javascript:alert(1))",
  "正文 <script>window.__unitXss=1</script> <img src=x onerror=alert(1)>"
].join("\n"))

assert.match(rendered, /<h1>标题一<\/h1>/)
assert.match(rendered, /<strong>加粗<\/strong>/)
assert.match(rendered, /<em>斜体<\/em>/)
assert.match(rendered, /<blockquote>/)
assert.match(rendered, /<ul><li>无序项<\/li><\/ul>/)
assert.match(rendered, /<ol><li>有序项<\/li><\/ol>/)
assert.match(rendered, /<ul class="task-list">/)
assert.match(rendered, /<input type="checkbox" disabled checked aria-label="只读任务项"/)
assert.match(rendered, /<input type="checkbox" disabled aria-label="只读任务项"/)
assert.match(rendered, /<table><thead><tr><th>列一<\/th><th>列二<\/th><\/tr><\/thead>/)
assert.match(rendered, /<td>值一<\/td><td>值二<\/td>/)
assert.match(rendered, /class="language-js"/)
assert.match(rendered, /<span class="tok-keyword">const<\/span>/)
assert.match(rendered, /<span class="tok-number">42<\/span>/)
assert.match(rendered, /<span class="tok-comment">\/\/ &lt;script&gt;alert\(1\)&lt;\/script&gt;<\/span>/)
assert.match(rendered, /<a href="https:\/\/example\.com\/a\?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">安全链接<\/a>/)
assert.ok(!rendered.includes("javascript:alert"), "unsafe link protocol is removed")
assert.ok(!rendered.includes("<script"), "raw script HTML is escaped")
assert.match(rendered, /&lt;script&gt;window\.__unitXss=1&lt;\/script&gt;/)
assert.match(rendered, /&lt;img src=x onerror=alert\(1\)&gt;/)
const taskInputs = rendered.match(/<input type="checkbox"[^>]*>/g) ?? []
assert.equal(taskInputs.length, 2, "task list renders one checkbox per task")
assert.ok(taskInputs.every(tag => tag.includes("disabled")), "task checkboxes are disabled read-only")
assert.equal(taskInputs.filter(tag => tag.includes(" checked")).length, 1, "only checked task is checked")

// Inline formatting inside code spans must stay literal.
const codeSpan = renderMarkdown("`**not bold** <tag>`")
assert.match(codeSpan, /<code>\*\*not bold\*\* &lt;tag&gt;<\/code>/)
assert.ok(!codeSpan.includes("<strong>"))

// P0-13 view draft helpers: stable defaults and field replacement.
const statusField = {
  id: "status", projectId: "p", key: "status", name: "状态", type: "SingleSelect",
  position: 0, disabled: false, defaultValue: "s1",
  choices: [{ id: "s1", fieldId: "status", name: "Todo", position: 0, color: null }]
}
const priorityField = {
  id: "priority", projectId: "p", key: "priority", name: "优先级", type: "SingleSelect",
  position: 1, disabled: false, defaultValue: "p1",
  choices: [{ id: "p1", fieldId: "priority", name: "Low", position: 0, color: null }]
}
const project = { id: "p", name: "P", description: "", archivedAt: null, fields: [statusField, priorityField] }
const normalized = normalizeConfig({ schemaVersion: 1, layout: "board" }, project)
assert.equal(normalized.layout, "board")
assert.equal(normalized.groupBy, "status")
assert.equal(normalized.columns.length, 2)
assert.equal(normalized.cardFields[0], "status")
const query = queryFromConfig({ ...normalized, search: "  abc  " }, "board", "cursor-1")
assert.equal(query.search, "abc")
assert.equal(query.groupBy, "status")
assert.equal(query.cursor, "cursor-1")
const tableQuery = queryFromConfig(normalized, "table")
assert.equal(tableQuery.groupBy, undefined)
const replaced = replaceFieldEverywhere({
  ...normalized,
  filter: { op: "eq", fieldId: "priority", value: "p1" },
  sortBy: "priority", groupBy: "priority",
  columns: [{ fieldId: "priority", width: 160, visible: true }],
  cardFields: ["priority"]
}, "priority", priorityField, { ...priorityField, id: "priority2", choices: [{ ...priorityField.choices[0], id: "p2" }] })
assert.equal(replaced.filter.fieldId, "priority2")
assert.equal(replaced.filter.value, "p2")
assert.equal(replaced.sortBy, "priority2")
assert.equal(replaced.groupBy, "priority2")
assert.equal(replaced.columns[0].fieldId, "priority2")
assert.equal(replaced.cardFields[0], "priority2")

// P4C timeline helpers: inclusive calendar days, missing/reversed intervals, mapping persistence.
const sameDay = timelinePlacement("2026-12-22", "2026-12-22")
assert.equal(sameDay.kind, "valid")
assert.equal(sameDay.days, 1)
assert.equal(timelinePlacement("2026-12-20", "2026-12-24").days, 5)
assert.equal(timelinePlacement("2026-12-22", null).kind, "missing")
assert.equal(timelinePlacement("2026-12-25", "2026-12-22").kind, "reversed")
const startField = { ...priorityField, id: "start", key: "start", name: "开始", type: "Date", choices: [] }
const endField = { ...priorityField, id: "end", key: "end", name: "结束", type: "Date", choices: [] }
const dateProject = { ...project, fields: [statusField, startField, endField] }
const timelineDefaults = defaultTimelineFields(dateProject, { schemaVersion: 1, layout: "timeline" })
assert.equal(timelineDefaults.startFieldId, "start")
assert.equal(timelineDefaults.endFieldId, "end")
const timelineConfig = normalizeConfig({
  schemaVersion: 1, layout: "timeline", startFieldId: "start", endFieldId: "end",
  filter: { op: "eq", fieldId: "status", value: "s1" }
}, dateProject)
assert.equal(timelineConfig.layout, "timeline")
assert.equal(timelineConfig.startFieldId, "start")
assert.equal(timelineConfig.endFieldId, "end")
assert.equal(timelineConfig.filter.value, "s1")
const timelineQuery = queryFromConfig(timelineConfig, "timeline")
assert.equal(timelineQuery.groupBy, undefined)
assert.equal(timelineQuery.filter.fieldId, "status")
const replacedTimeline = replaceFieldEverywhere({
  ...timelineConfig, startFieldId: "replace", endFieldId: "end"
}, "replace", { ...startField, id: "replace" }, { ...startField, id: "start2" })
assert.equal(replacedTimeline.startFieldId, "start2")
assert.deepEqual(timelineRange([sameDay, timelinePlacement("2026-12-20", "2026-12-24")]).days.map(d => d.date),
  ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"])

console.log("PASS P5 unit: markdown safety/formatting and view draft helpers")
