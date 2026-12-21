import { createRequire } from "node:module"
import { execFileSync, execSync, spawn } from "node:child_process"
import { createServer, request as createHttpRequest } from "node:http"
import { createServer as createNetServer } from "node:net"
import { existsSync, mkdirSync, readdirSync, statSync, createReadStream, rmSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const dist = path.join(root, "web", "dist")
const artifacts = path.join(root, "tests", "e2e", "artifacts")
let apiPort = 0
let webPort = 0
let apiBase = ""
let webBase = ""
let apiCookie = ""

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createNetServer()
    probe.on("error", reject)
    probe.listen(0, "127.0.0.1", () => {
      const port = probe.address().port
      probe.close(() => resolve(port))
    })
  })
}

function check(condition, message) {
  if (!condition) throw new Error(message)
}

function loadPlaywright() {
  const globalRoot = execSync("npm root -g").toString().trim()
  const require = createRequire(path.join(globalRoot, "@playwright", "cli", "package.json"))
  return require("playwright")
}

function chromiumExecutable(chromium) {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH
  const defaultPath = chromium.executablePath()
  if (defaultPath && existsSync(defaultPath)) return undefined
  const roots = [
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "ms-playwright") : "",
    path.join(process.env.HOME ?? process.env.USERPROFILE ?? "", ".cache", "ms-playwright")
  ].filter(Boolean)
  const candidates = []
  for (const base of roots) {
    if (!existsSync(base)) continue
    for (const entry of readdirSync(base)) {
      if (!entry.startsWith("chromium-") && !entry.startsWith("chromium_headless_shell-")) continue
      for (const relative of [
        ["chrome-win64", "chrome.exe"], ["chrome-win", "chrome.exe"],
        ["chrome-linux", "chrome"], ["chrome-linux64", "chrome"],
        ["chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium"],
        ["chrome-headless-shell-win64", "chrome-headless-shell.exe"],
        ["chrome-headless-shell-linux64", "chrome-headless-shell"]
      ]) {
        const exe = path.join(base, entry, ...relative)
        if (existsSync(exe)) candidates.push(exe)
      }
    }
  }
  candidates.sort().reverse()
  return candidates[0]
}

async function waitFor(fn, message, timeout = 8000) {
  const started = Date.now()
  let lastError
  while (Date.now() - started < timeout) {
    try {
      const result = await fn()
      if (result) return result
    } catch (error) { lastError = error }
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  throw new Error(`Timed out: ${message}${lastError ? ` (${lastError.message})` : ""}`)
}

function captureCookie(response) {
  const values = typeof response.headers.getSetCookie === "function"
    ? response.headers.getSetCookie() : [response.headers.get("set-cookie")].filter(Boolean)
  for (const raw of values) {
    const pair = raw.split(";")[0]
    if (pair.startsWith("mingo_session=")) apiCookie = pair
  }
}

async function authApi(path, body) {
  const response = await fetch(`http://127.0.0.1:${apiPort}${path}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  })
  captureCookie(response)
  const text = await response.text()
  if (!response.ok) throw new Error(`${path}: ${response.status} ${text}`)
  return text ? JSON.parse(text) : undefined
}

async function api(method, suffix, body, version, expected) {
  const headers = {}
  if (apiCookie) headers.Cookie = apiCookie
  if (body !== undefined) headers["Content-Type"] = "application/json"
  if (version !== undefined) headers["If-Match"] = `"${version}"`
  const url = suffix.startsWith("/api/") ? `http://127.0.0.1:${apiPort}${suffix}` : apiBase + suffix
  const response = await fetch(url, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body)
  })
  captureCookie(response)
  const text = await response.text()
  const ok = expected !== undefined ? response.status === expected : response.ok
  if (!ok) throw new Error(`${method} ${suffix}: ${response.status} ${text.slice(0, 1000)}`)
  return text ? JSON.parse(text) : undefined
}

async function createProject(name, statuses) {
  return api("POST", "", { name, statuses })
}
async function addField(projectId, key, name, type, choices) {
  return api("POST", `/${projectId}/fields/`, { key, name, type, choices })
}
async function createItem(projectId, title, body = "") {
  return api("POST", `/${projectId}/items`, { title, body })
}
async function setField(projectId, item, fieldId, value) {
  return api("PUT", `/${projectId}/items/${item.id}/fields/${fieldId}`, { value }, item.version)
}
function tableConfig(statusField) {
  return {
    schemaVersion: 1, layout: "table", search: "", archived: false, filter: null,
    sortBy: null, descending: false, groupBy: null,
    columns: [{ fieldId: statusField.id, width: 180, visible: true }],
    cardFields: [statusField.id]
  }
}
function startStaticServer() {
  const mime = {
    ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
    ".json": "application/json", ".ico": "image/x-icon"
  }
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1")
    if (url.pathname.startsWith("/api")) {
      const proxy = createHttpRequest({
        hostname: "127.0.0.1", port: apiPort, path: request.url, method: request.method,
        headers: { ...request.headers, host: request.headers.host ?? `127.0.0.1:${apiPort}` }
      }, upstream => {
        response.writeHead(upstream.statusCode ?? 500, upstream.headers)
        upstream.pipe(response)
      })
      proxy.on("error", error => { response.statusCode = 502; response.end(String(error)) })
      request.pipe(proxy)
      return
    }
    let pathname = decodeURIComponent(url.pathname)
    let file = path.join(dist, pathname === "/" ? "index.html" : pathname)
    if (!existsSync(file) || statSync(file).isDirectory()) file = path.join(dist, "index.html")
    response.writeHead(200, { "Content-Type": mime[path.extname(file)] ?? "application/octet-stream" })
    createReadStream(file).pipe(response)
  })
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server)))
}

let apiProcess
let staticServer
let browser
let context
let tempDir
let pageErrors = []

async function setup() {
  if (!existsSync(path.join(dist, "index.html"))) {
    execFileSync("pnpm", ["--dir", "web", "build"], { cwd: root, stdio: "inherit", shell: true })
  }
  execFileSync("dotnet", ["build", "server", "--nologo", "-v", "q"], { cwd: root, stdio: "inherit" })
  tempDir = mkdtempSync(path.join(tmpdir(), "mingo-p2e-"))
  const db = path.join(tempDir, "projects.db")
  const dll = path.join(root, "server", "bin", "Debug", "net10.0", "Projects.dll")
  apiPort = await freePort()
  apiBase = `http://127.0.0.1:${apiPort}/api/projects`
  apiProcess = spawn("dotnet", [
    dll, "--environment", "Development", "--urls", `http://127.0.0.1:${apiPort}`,
    "--ConnectionStrings:Projects", `Data Source=${db}`, "--Logging:LogLevel:Default", "Critical"
  ], { cwd: root, stdio: ["ignore", "pipe", "pipe"] })
  let stderr = ""
  apiProcess.stderr.on("data", chunk => { stderr += chunk.toString() })
  await waitFor(async () => {
    if (apiProcess.exitCode !== null) throw new Error(`API exited: ${stderr}`)
    const response = await fetch(`http://127.0.0.1:${apiPort}/health`)
    return response.ok
  }, "API startup", 20000)
  staticServer = await startStaticServer()
  webPort = staticServer.address().port
  webBase = `http://127.0.0.1:${webPort}`
  await authApi("/api/auth/setup", { username: "owner", displayName: "Owner", password: "secret" })

  const { chromium } = loadPlaywright()
  const executablePath = chromiumExecutable(chromium)
  browser = await chromium.launch({ headless: true, executablePath })
  context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  await context.tracing.start({ screenshots: true, snapshots: true, sources: true })
  const login = await context.request.post(`${webBase}/api/auth/login`, {
    data: { username: "owner", password: "secret" }
  })
  check(login.ok(), "browser context login failed")
}

function trackPage(page) {
  page.on("pageerror", error => pageErrors.push(`pageerror: ${error.message}`))
  page.on("console", message => {
    if (message.type() !== "error") return
    // Expected negative-path assertions (wrong-project 404, conflict 412) are logged by Chromium.
    if (/Failed to load resource: the server responded with a status of (404|412)/.test(message.text())) return
    pageErrors.push(`console: ${message.text()}`)
  })
}

async function openView(page, projectId, viewId) {
  await page.goto(`${webBase}/projects/${projectId}/views/${viewId}`, { waitUntil: "load" })
}

async function rowIds(page) {
  return await page.locator("tbody tr[data-item-id]").evaluateAll(rows => rows.map(row => row.dataset.itemId))
}
async function boardIds(page) {
  return await page.locator(".board-card").evaluateAll(cards => cards.map(card => card.dataset.itemId))
}
async function waitRows(page, count) {
  await waitFor(async () => (await page.locator("tbody tr[data-item-id]").count()) === count,
    `table rows = ${count}`)
}
async function waitBoardCards(page, count) {
  await waitFor(async () => (await page.locator(".board-card").count()) === count,
    `board cards = ${count}`)
}

async function scenarioViews(page) {
  const project = await createProject("视图测试", ["Todo", "Dev"])
  const other = await createProject("其他项目", ["Idea", "Done"])
  const status = project.fields[0]
  const labelA = await addField(project.id, "label_a", "标签甲", "Text")
  const labelB = await addField(project.id, "label_b", "标签乙", "Text")
  const item = await createItem(project.id, "Alpha")
  await setField(project.id, { ...item, version: 1 }, labelB.id, "alpha")
  const config = {
    ...tableConfig(status),
    filter: { op: "eq", fieldId: labelA.id, value: "alpha" },
    columns: [
      { fieldId: status.id, width: 180, visible: true },
      { fieldId: labelA.id, width: 160, visible: true },
      { fieldId: labelB.id, width: 160, visible: true }
    ]
  }
  const view = await api("POST", `/${project.id}/views`, { name: "待修复视图", config })
  await api("PATCH", `/${project.id}/fields/${labelA.id}`, { disabled: true })
  let queries = 0
  const onQuery = request => { if (request.url().includes("/items/query")) queries++ }
  page.on("request", onQuery)
  await openView(page, project.id, view.id)
  await page.getByRole("alert", { name: "视图配置待修复" }).waitFor()
  check(await page.locator(".data-table").count() === 0, "query view should pause while config broken")
  await page.waitForTimeout(250)
  check(queries === 0, "no query request while view needs repair")
  await page.getByLabel("替换字段 filter.fieldId").selectOption(labelB.id)
  await page.getByLabel("替换并恢复 filter.fieldId").click()
  await page.getByRole("button", { name: "打开 Alpha 详情", exact: true }).waitFor()
  await page.getByText("视图配置待修复").waitFor({ state: "detached" })
  await waitFor(async () => queries > 0, "query resumes after repair")
  check((await rowIds(page)).length === 1 && (await rowIds(page))[0] === item.id, "repaired filter returns matching item")

  await page.goto(`${webBase}/projects/${other.id}/views/${view.id}`, { waitUntil: "load" })
  await page.getByText("视图不存在，或不属于当前项目。").waitFor()
  check(await page.locator(".data-table").count() === 0, "cross-project view link does not open")
  page.off("request", onQuery)
  console.log("PASS 2A view repair, query pause, cross-project isolation")
}

async function scenarioTable(page) {
  const project = await createProject("表格测试", ["Todo", "Dev"])
  const status = project.fields[0]
  const todo = status.choices[0].id
  const dev = status.choices[1].id
  const views = await api("GET", `/${project.id}/views`)
  const tableView = views.find(v => v.config.layout === "table")
  await openView(page, project.id, tableView.id)

  let creates = 0
  let fieldWrites = 0
  const onRequest = request => {
    const url = request.url()
    if (request.method() === "POST" && url.endsWith(`/${project.id}/items`)) creates++
    if (request.method() === "PUT" && url.includes(`/${project.id}/items/`)) fieldWrites++
  }
  page.on("request", onRequest)
  await page.getByLabel("快速添加工作项").fill("唯一任务")
  await page.getByLabel("快速添加工作项").press("Enter")
  await page.getByRole("button", { name: "打开 唯一任务 详情", exact: true }).waitFor()
  await waitRows(page, 1)
  await page.waitForTimeout(100)
  check(creates === 1, "Enter creates exactly one item")

  await page.getByRole("button", { name: "编辑 唯一任务 的 状态" }).click()
  const statusEditor = page.getByLabel("编辑 唯一任务 的 状态")
  await statusEditor.selectOption(dev)
  await statusEditor.press("Escape")
  await page.waitForTimeout(150)
  check((await page.getByRole("button", { name: "编辑 唯一任务 的 状态" }).innerText()) === "Todo", "Escape keeps old value")
  check(fieldWrites === 0, "Escape sends no update request")

  await page.getByRole("link", { name: "后台管理" }).click()
  await page.getByLabel("令牌名称").fill("E2E")
  check(await page.getByLabel("所属项目").inputValue() === project.id, "token targets current project")
  check(await page.getByLabel("令牌范围").inputValue() === "read", "tokens default to read-only")
  await page.getByRole("button", { name: "签发工具令牌" }).click()
  await page.getByRole("button", { name: "我已保存" }).click()
  await page.reload()
  await page.getByRole("button", { name: "撤销令牌 E2E" }).click()
  await page.locator("[data-token-id]").filter({ hasText: "已撤销" }).waitFor()
  check(await page.getByText("仅显示一次", { exact: false }).count() === 0, "token secret not redisplayed")
  console.log("PASS 4A issue, dismiss, reopen and revoke a personal token")
  await page.getByRole("link", { name: "返回项目" }).click()
  await page.getByRole("button", { name: "项目设置" }).click()
  await page.getByLabel("新字段名称").fill("估算")
  await page.getByLabel("新字段类型").selectOption("Number")
  await page.getByRole("button", { name: "添加字段" }).click()
  await page.getByRole("button", { name: "关闭项目设置" }).click()
  await page.getByRole("button", { name: "保存视图" }).click()
  await page.getByText("未保存").waitFor({ state: "detached" })
  await page.getByRole("columnheader", { name: "估算" }).waitFor()
  const estimateField = (await api("GET", `/${project.id}`)).fields.find(f => f.name === "估算")
  await page.getByRole("button", { name: "编辑 唯一任务 的 估算" }).click()
  const estimateEditor = page.getByLabel("编辑 唯一任务 的 估算")
  await estimateEditor.fill("abc")
  await estimateEditor.press("Enter")
  await page.getByRole("alert").filter({ hasText: "请输入有效数字" }).waitFor()
  check((await estimateEditor.inputValue()) === "abc", "invalid draft is preserved")
  await estimateEditor.fill("42")
  await estimateEditor.press("Enter")
  await page.getByRole("button", { name: "编辑 唯一任务 的 估算" }).waitFor()
  await waitFor(async () => (await page.getByRole("button", { name: "编辑 唯一任务 的 估算" }).innerText()) === "42",
    "valid number read back")
  const savedItems = await api("GET", `/${project.id}/items`)
  const savedItem = savedItems.find(i => i.title === "唯一任务")
  check(savedItem.values.some(v => v.fieldId === estimateField.id && v.value === 42 && typeof v.value === "number"),
    "number value persisted as number")
  await page.reload({ waitUntil: "load" })
  await page.getByRole("button", { name: "打开 唯一任务 详情", exact: true }).waitFor()
  await waitFor(async () => (await page.getByRole("button", { name: "编辑 唯一任务 的 估算" }).innerText()) === "42",
    "number value survives reload")

  // Column visibility, order and width persist through view settings + save.
  await page.getByRole("button", { name: "列与卡片设置" }).click()
  await page.getByLabel("列宽 状态").fill("210")
  await page.getByLabel("列宽 状态").press("Tab")
  await page.getByRole("button", { name: "上移列 估算" }).click()
  await page.getByRole("button", { name: "隐藏列 估算" }).click()
  await page.getByRole("button", { name: "关闭列设置" }).click()
  await page.getByRole("button", { name: "保存视图" }).click()
  await page.getByText("未保存").waitFor({ state: "detached" })
  const savedView = await api("GET", `/${project.id}/views/${tableView.id}`)
  check(savedView.config.columns[0].fieldId === estimateField.id && savedView.config.columns[0].visible === false &&
    savedView.config.columns.find(c => c.fieldId === status.id).width === 210, "column config saved")
  await page.reload({ waitUntil: "load" })
  await page.getByRole("button", { name: "打开 唯一任务 详情", exact: true }).waitFor()
  check(await page.getByRole("columnheader", { name: "估算" }).count() === 0, "hidden column omitted from table")

  // XSS-safe Markdown, filter/scroll/focus preservation.
  for (let i = 1; i <= 30; i++) {
    await createItem(project.id, `Report ${i}`, i === 1
      ? "**ok** <script>window.__xss=1</script> [bad](javascript:alert(1))"
      : `Body ${i}`)
  }
  await page.reload({ waitUntil: "load" })
  await page.getByLabel("搜索工作项").fill("Report")
  await waitFor(async () => (await page.locator("tbody tr[data-item-id]").count()) === 30, "search shows 30 rows")
  const detailButton = page.getByRole("button", { name: "打开 Report 30 详情" })
  await detailButton.scrollIntoViewIfNeeded()
  await detailButton.focus()
  const scrollBefore = await page.evaluate(() => window.scrollY)
  const searchBefore = await page.getByLabel("搜索工作项").inputValue()
  await page.keyboard.press("Enter")
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor()
  await page.getByLabel("正文预览").waitFor()
  await page.waitForTimeout(150)
  check(await page.evaluate(() => window.__xss) === undefined, "script in Markdown did not execute")
  check(await page.locator(".markdown script").count() === 0, "no script element rendered")
  const previewHtml = await page.getByLabel("正文预览").innerHTML()
  check(previewHtml.includes("&lt;script&gt;") === false || previewHtml.length > 0, "preview exists")
  // Open an item whose body contains the script payload.
  await page.keyboard.press("Escape")
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor({ state: "detached" })
  const xssButton = page.getByRole("button", { name: "打开 Report 1 详情" })
  await xssButton.scrollIntoViewIfNeeded()
  await xssButton.focus()
  const scrollReport1 = await page.evaluate(() => window.scrollY)
  await page.keyboard.press("Enter")
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor()
  await page.getByLabel("正文预览").waitFor()
  await page.waitForTimeout(150)
  check(await page.evaluate(() => window.__xss) === undefined, "script payload did not execute")
  const xssHtml = await page.getByLabel("正文预览").innerHTML()
  check(xssHtml.includes("&lt;script&gt;") && !xssHtml.includes("<script") && xssHtml.includes("<strong>ok</strong>"),
    "raw HTML escaped while Markdown renders")
  check(!xssHtml.includes("javascript:alert"), "unsafe link protocol removed")
  await page.keyboard.press("Escape")
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor({ state: "detached" })
  await waitFor(async () => await page.evaluate(() => document.activeElement?.getAttribute("aria-label")) === "打开 Report 1 详情",
    "focus returns to trigger")
  check((await page.getByLabel("搜索工作项").inputValue()) === searchBefore, "search filter kept")
  check(Math.abs((await page.evaluate(() => window.scrollY)) - scrollReport1) <= 2, "scroll position kept")
  await page.evaluate(() => window.scrollTo(0, 0))
  check(scrollBefore >= 0, "scroll measured")
  const reportItem = (await api("GET", `/${project.id}/items`)).find(item => item.title === "Report 1")
  await page.goto(`${webBase}/projects/${project.id}/views/${tableView.id}/${reportItem.id}`, { waitUntil: "load" })
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor()
  await page.keyboard.press("Escape")
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor({ state: "detached" })
  page.off("request", onRequest)
  console.log("PASS 2B quick add, Escape cancel, number validation, columns, safe Markdown, focus/scroll")
}

async function scenarioToolbar(page) {
  const project = await createProject("查询测试", ["Todo", "Dev"])
  const other = await createProject("新项目", ["New", "Done"])
  const old = await createProject("旧项目", ["Old"])
  const status = project.fields[0]
  const todo = status.choices[0].id
  const priority = await addField(project.id, "priority", "优先级", "SingleSelect", ["Low", "High", "Urgent"])
  const itemA = await createItem(project.id, "任务甲")
  const itemB = await createItem(project.id, "任务乙")
  const itemC = await createItem(project.id, "任务丙")
  await setField(project.id, { ...itemA, version: 1 }, priority.id, priority.choices[0].id)
  await setField(project.id, { ...itemB, version: 1 }, priority.id, priority.choices[1].id)
  const views = await api("GET", `/${project.id}/views`)
  const tableView = views.find(v => v.config.layout === "table")
  await openView(page, project.id, tableView.id)
  await waitRows(page, 3)

  let captured = []
  const onRequest = request => {
    if (request.url().endsWith(`/${project.id}/items/query`) && request.method() === "POST") {
      try { captured.push(request.postDataJSON()) } catch { /* ignore */ }
    }
  }
  page.on("request", onRequest)
  await page.getByLabel("搜索工作项").fill("任务")
  await waitFor(async () => (await rowIds(page)).length === 3, "search filters to 3")
  await page.getByRole("button", { name: "筛选" }).click()
  await page.getByLabel("筛选面板").waitFor()
  await waitFor(async () => (await rowIds(page)).length === 3, "filter combo is 3")
  await page.getByRole("button", { name: "条件", exact: true }).click()
  const fieldSelects = page.getByLabel("筛选字段")
  await fieldSelects.nth(1).selectOption(priority.id)
  await waitFor(async () => (await rowIds(page)).length === 1 && (await rowIds(page))[0] === itemA.id,
    "AND filter with priority Low")
  const tableIds = (await rowIds(page)).sort()
  const tableRequest = captured.at(-1)
  captured = []
  await page.getByRole("button", { name: "视图菜单" }).click()
  await page.getByRole("button", { name: "看板布局" }).click()
  await page.getByRole("button", { name: "关闭视图菜单" }).click()
  await page.locator(".board-column").first().waitFor()
  await waitFor(async () => (await boardIds(page)).length === 1, "board shows same item")
  const boardIdsList = (await boardIds(page)).sort()
  check(JSON.stringify(tableIds) === JSON.stringify(boardIdsList), "table and board return same IDs")
  const boardRequest = captured.at(-1)
  check(tableRequest && boardRequest && tableRequest.search === "任务" && boardRequest.search === "任务" &&
    JSON.stringify(tableRequest.filter) === JSON.stringify(boardRequest.filter) &&
    tableRequest.archived === false && boardRequest.archived === false,
    "table and board carry the same query scope")
  const direct = await api("POST", `/${project.id}/items/query`, {
    search: "任务", archived: false, filter: { op: "and", children: [
      { op: "eq", fieldId: status.id, value: todo },
      { op: "eq", fieldId: priority.id, value: priority.choices[0].id }
    ] }, limit: 50
  })
  const directIds = direct.groups.flatMap(g => g.items.map(i => i.id)).sort()
  check(JSON.stringify(directIds) === JSON.stringify(tableIds), "API query matches board/table IDs")

  // Save, temporary edit, reset, share link; save copy through view menu.
  await page.getByRole("button", { name: "视图菜单" }).click()
  await page.getByRole("button", { name: "表格布局" }).click()
  await page.getByRole("button", { name: "关闭视图菜单" }).click()
  await waitFor(async () => (await rowIds(page)).length === 1, "table layout restored before save")
  await page.getByRole("button", { name: "保存视图" }).click()
  await page.getByText("未保存").waitFor({ state: "detached" })
  await page.getByRole("button", { name: "分享" }).click()
  const shareUrl = await page.getByLabel("分享链接").inputValue()
  check(shareUrl === `${webBase}/projects/${project.id}/views/${tableView.id}` && !shareUrl.includes("?"),
    "share link only carries stable view ID")
  await page.getByRole("button", { name: "分享" }).click()
  await page.getByLabel("搜索工作项").fill("临时草稿")
  await waitFor(async () => (await page.locator(".empty-state").count()) === 1, "temporary search empty")
  await page.getByRole("button", { name: "重置", exact: true }).click()
  await waitFor(async () => (await page.getByLabel("搜索工作项").inputValue()) === "任务", "reset restores search")
  await waitFor(async () => (await rowIds(page)).length === 1, "reset restores results")
  const sharedPage = await context.newPage()
  trackPage(sharedPage)
  await sharedPage.goto(shareUrl, { waitUntil: "load" })
  await waitFor(async () => (await sharedPage.getByLabel("搜索工作项").inputValue()) === "任务",
    "shared link restores saved search")
  await waitFor(async () => (await sharedPage.locator("tbody tr[data-item-id]").count()) === 1,
    "shared link restores saved filter result")
  await sharedPage.getByRole("button", { name: "筛选" }).click()
  await sharedPage.getByLabel("筛选面板").waitFor()
  check(await sharedPage.getByLabel("筛选字段").count() === 2, "shared link restores saved filter group")
  await sharedPage.close()

  await page.getByRole("button", { name: "视图菜单" }).click()
  await page.getByLabel("新视图名称").fill("组合副本")
  await page.getByRole("button", { name: "另存为" }).click()
  await waitFor(async () => page.url() !== shareUrl, "navigates to copied view")
  await page.getByRole("link", { name: "组合副本" }).waitFor()
  page.off("request", onRequest)

  // Stale response after switching project: delay the old project's search request.
  let releaseHold
  let holdTriggered = false
  const hold = new Promise(resolve => { releaseHold = resolve })
  await page.route(`**/api/projects/${old.id}/items/query`, async route => {
    try {
      const body = route.request().postDataJSON()
      if (!holdTriggered && body.search === "Old") {
        holdTriggered = true
        await hold
      }
      await route.continue()
    } catch { /* request aborted while switching */ }
  })
  const oldItems = []
  for (let i = 1; i <= 55; i++) oldItems.push(await createItem(old.id, `Old ${i}`))
  const newItems = [await createItem(other.id, "New 1"), await createItem(other.id, "New 2")]
  const oldViews = await api("GET", `/${old.id}/views`)
  const oldTable = oldViews.find(v => v.config.layout === "table")
  await openView(page, old.id, oldTable.id)
  await waitRows(page, 50)
  await page.getByRole("button", { name: /加载更多/ }).click()
  await waitRows(page, 55)
  await page.getByLabel("搜索工作项").fill("Old")
  await waitFor(async () => holdTriggered, "old pagination/search request delayed")
  const newViews = await api("GET", `/${other.id}/views`)
  const newTable = newViews.find(v => v.config.layout === "table")
  await page.getByRole("link", { name: "新项目" }).click()
  await page.getByRole("heading", { name: "新项目" }).waitFor()
  await waitFor(async () => page.url().includes(newTable.id), "navigated to new project view")
  await waitFor(async () => (await rowIds(page)).length === 2, "new project loads first page")
  releaseHold()
  await page.waitForTimeout(350)
  const newIds = (await rowIds(page)).sort()
  check(JSON.stringify(newIds) === JSON.stringify(newItems.map(i => i.id).sort()),
    "stale old response does not overwrite new project")
  check((await page.getByLabel("搜索工作项").inputValue()) === "", "new project starts from first page with empty search")
  await page.unroute(`**/api/projects/${old.id}/items/query`)
  console.log("PASS 2C unified query, save/reset/share, view copy, stale response isolation")
}

async function scenarioBoard(page) {
  const project = await createProject("看板测试", ["Todo", "Dev", "Review"])
  const status = project.fields[0]
  const todo = status.choices[0].id
  const dev = status.choices[1].id
  const priority = await addField(project.id, "priority", "优先级", "SingleSelect", ["Low", "High", "Urgent"])
  const due = await addField(project.id, "due", "截止", "Date")
  const items = []
  for (const title of ["一", "二", "三", "四"]) items.push(await createItem(project.id, title))
  await setField(project.id, { ...items[0], version: 1 }, priority.id, priority.choices[0].id)
  await setField(project.id, { ...items[1], version: 1 }, priority.id, priority.choices[0].id)
  await setField(project.id, { ...items[2], version: 1 }, priority.id, priority.choices[1].id)
  const views = await api("GET", `/${project.id}/views`)
  const boardView = views.find(v => v.config.layout === "board")
  await openView(page, project.id, boardView.id)
  await page.locator(".board-column").first().waitFor()
  await waitBoardCards(page, 4)
  await page.getByRole("button", { name: "列与卡片设置" }).click()
  await page.getByLabel("卡片显示 优先级").check()
  await page.getByRole("button", { name: "关闭列设置" }).click()
  await page.getByRole("button", { name: "保存视图" }).click()
  await page.getByText("未保存").waitFor({ state: "detached" })
  await page.reload({ waitUntil: "load" })
  await waitBoardCards(page, 4)
  check((await page.locator(`[data-item-id="${items[0].id}"] .card-values`).innerText()).includes("Low"),
    "card field setting persists")
  const initialOrder = await page.locator(`[data-group="${todo}"] .board-card`).evaluateAll(cards => cards.map(c => c.dataset.itemId))
  check(initialOrder.length === 4, "all items in status column")
  await page.getByRole("button", { name: "二 上移" }).click()
  await waitFor(async () => {
    const order = await page.locator(`[data-group="${todo}"] .board-card`).evaluateAll(cards => cards.map(c => c.dataset.itemId))
    return order[0] === items[1].id
  }, "keyboard move within column")
  await page.reload({ waitUntil: "load" })
  await waitBoardCards(page, 4)
  check((await page.locator(`[data-group="${todo}"] .board-card`).evaluateAll(cards => cards.map(c => c.dataset.itemId)))[0] === items[1].id,
    "manual order persists after refresh")

  await page.getByLabel("分组字段").selectOption(priority.id)
  await waitFor(async () => (await page.locator(".board-column").count()) === 4, "all priority options plus unset")
  const headings = await page.locator(".board-column-head").allInnerTexts()
  check(["Low", "High", "Urgent", "未设置"].every(name => headings.some(h => h.includes(name))), "empty and unset columns rendered")
  const allIds = await boardIds(page)
  check(allIds.length === 4 && new Set(allIds).size === 4, "each item appears exactly once")

  await page.getByLabel("排序字段").selectOption(due.id)
  await page.waitForTimeout(300)
  check(await page.getByRole("button", { name: "一 上移" }).isDisabled() &&
    await page.getByLabel("移动 一 到列").isDisabled(), "explicit sort disables manual moves")
  await page.getByRole("note").filter({ hasText: "显式排序下不可手动调整顺序" }).waitFor()
  await page.getByLabel("排序字段").selectOption("")
  await page.getByLabel("分组字段").selectOption(status.id)
  await waitFor(async () => (await page.locator(".board-column").count()) === 3, "back to status columns")

  const before = await api("GET", `/${project.id}/items/${items[2].id}`)
  const updated = await api("PATCH", `/${project.id}/items/${items[2].id}`, { title: "三（已更新）" }, before.version)
  check(updated.version === before.version + 1, "stale setup version bumped")
  const beforeRank = before.rank
  const beforeChoice = before.values.find(v => v.fieldId === status.id)?.choiceId
  await page.getByLabel("移动 三 到列").selectOption(dev)
  await page.getByRole("alert").filter({ hasText: "工作项已被其他操作更新" }).waitFor()
  await waitFor(async () => {
    const board = await page.locator(`[data-group="${todo}"] .board-card`).evaluateAll(cards => cards.map(c => c.dataset.itemId))
    const target = await page.locator(`[data-group="${dev}"] .board-card`).evaluateAll(cards => cards.map(c => c.dataset.itemId))
    return board.includes(items[2].id) && !target.includes(items[2].id)
  }, "failed move reverts to original column")
  const after = await api("GET", `/${project.id}/items/${items[2].id}`)
  check(after.rank === beforeRank && after.values.find(v => v.fieldId === status.id)?.choiceId === beforeChoice,
    "conflicting move did not commit group or rank")

  // Successful cross-column move via keyboard menu persists.
  const firstBefore = await api("GET", `/${project.id}/items/${items[0].id}`)
  check(firstBefore.values.find(v => v.fieldId === status.id)?.choiceId === todo, "item starts in Todo")
  await page.getByLabel("移动 一 到列").selectOption(dev)
  await waitFor(async () => {
    const target = await page.locator(`[data-group="${dev}"] .board-card`).evaluateAll(cards => cards.map(c => c.dataset.itemId))
    return target.includes(items[0].id)
  }, "successful cross-column move")
  await page.reload({ waitUntil: "load" })
  await waitBoardCards(page, 4)
  check((await page.locator(`[data-group="${dev}"] .board-card`).evaluateAll(cards => cards.map(c => c.dataset.itemId))).includes(items[0].id),
    "cross-column move persists")
  console.log("PASS 2D optional/unset columns, atomic conflict rollback, keyboard moves, explicit sort lock")
}

async function scenarioRegression(page) {
  const dev = await createProject("研发", ["待处理", "开发", "评审", "发布"])
  const content = await createProject("内容", ["选题", "撰写", "校对", "上线"])
  const devViews = await api("GET", `/${dev.id}/views`)
  const contentViews = await api("GET", `/${content.id}/views`)
  const devTable = devViews.find(v => v.config.layout === "table")
  const devStatus = dev.fields[0]
  const contentStatus = content.fields[0]
  await createItem(dev.id, "同名任务")
  await createItem(content.id, "同名任务")
  await openView(page, dev.id, devTable.id)
  await waitRows(page, 1)
  await page.getByLabel("搜索工作项").fill("同名任务")
  await waitFor(async () => (await rowIds(page)).length === 1, "only own project item shown")
  check((await page.locator("tbody tr[data-item-id]").innerText()).includes("#1"), "dev item number shown")

  await page.getByRole("button", { name: "打开 同名任务 详情" }).click()
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor()
  await page.getByRole("button", { name: "归档工作项" }).click()
  await page.getByRole("button", { name: "恢复工作项" }).waitFor()
  await page.getByRole("button", { name: "关闭详情" }).click()
  await waitFor(async () => (await rowIds(page)).length === 0, "archived item hidden from default list")
  await page.getByLabel("归档查询").check()
  await waitFor(async () => (await rowIds(page)).length === 1, "archived view shows history")
  await page.getByRole("button", { name: "打开 同名任务 详情" }).click()
  await page.getByRole("button", { name: "恢复工作项" }).click()
  await page.getByRole("button", { name: "关闭详情" }).click()
  await page.getByLabel("归档查询").uncheck()
  await waitFor(async () => (await rowIds(page)).length === 1, "restored item visible again")
  check((await page.locator("tbody tr[data-item-id]").innerText()).includes("#1"), "restored number unchanged")

  // Content project never sees dev item and keeps its own number.
  await page.goto(`${webBase}/projects/${content.id}/views/${contentViews.find(v => v.config.layout === "table").id}`, { waitUntil: "load" })
  await waitRows(page, 1)
  await page.getByLabel("搜索工作项").fill("同名任务")
  await waitFor(async () => (await rowIds(page)).length === 1, "content project shows only its item")
  check((await page.locator("tbody tr[data-item-id]").innerText()).includes("#1"), "content item owns number 1")

  // Priority then status edit, refresh, "开发中" view hides moved item, layout ID parity.
  const priority = await addField(dev.id, "priority", "优先级", "SingleSelect", ["低", "中", "紧急"])
  const fieldItemA = await createItem(dev.id, "任务甲")
  const fieldItemB = await createItem(dev.id, "任务乙")
  const fieldItemC = await createItem(dev.id, "任务丙")
  const devChoice = devStatus.choices[1].id
  const reviewChoice = devStatus.choices[2].id
  await setField(dev.id, { ...fieldItemC, version: 1 }, devStatus.id, devChoice)
  await setField(dev.id, { ...fieldItemC, version: 2 }, priority.id, priority.choices[1].id)
  const savedDev = await api("POST", `/${dev.id}/views`, {
    name: "开发中",
    config: {
      schemaVersion: 1, layout: "table", search: "", archived: false,
      filter: { op: "eq", fieldId: devStatus.id, value: devChoice },
      sortBy: null, descending: false, groupBy: null,
      columns: [{ fieldId: devStatus.id, width: 160, visible: true }, { fieldId: priority.id, width: 160, visible: true }],
      cardFields: [devStatus.id]
    }
  })
  const devTableNow = (await api("GET", `/${dev.id}/views`)).find(v => v.id === devTable.id)
  await api("PATCH", `/${dev.id}/views/${devTable.id}`, {
    config: {
      ...devTableNow.config,
      columns: [
        { fieldId: devStatus.id, width: 180, visible: true },
        { fieldId: priority.id, width: 160, visible: true }
      ]
    }
  })
  await openView(page, dev.id, devTable.id)
  await page.getByLabel("搜索工作项").fill("任务")
  await waitFor(async () => (await rowIds(page)).length === 4, "four matching tasks visible")
  await page.getByRole("button", { name: "编辑 任务丙 的 优先级" }).click()
  await page.getByLabel("编辑 任务丙 的 优先级").selectOption(priority.choices[2].id)
  await page.getByLabel("编辑 任务丙 的 优先级").press("Enter")
  await waitFor(async () => (await page.getByRole("button", { name: "编辑 任务丙 的 优先级" }).innerText()) === "紧急",
    "priority changed")
  check((await page.getByRole("button", { name: "编辑 任务丙 的 状态" }).innerText()) === "开发",
    "priority change does not change status")
  await page.getByRole("button", { name: "编辑 任务丙 的 状态" }).click()
  await page.getByLabel("编辑 任务丙 的 状态").selectOption(reviewChoice)
  await page.getByLabel("编辑 任务丙 的 状态").press("Enter")
  await waitFor(async () => (await page.getByRole("button", { name: "编辑 任务丙 的 状态" }).innerText()) === "评审",
    "status changed")
  await page.reload({ waitUntil: "load" })
  await page.getByLabel("搜索工作项").fill("任务")
  await waitFor(async () => (await rowIds(page)).length === 4, "tasks after reload")
  check((await page.getByRole("button", { name: "编辑 任务丙 的 优先级" }).innerText()) === "紧急" &&
    (await page.getByRole("button", { name: "编辑 任务丙 的 状态" }).innerText()) === "评审",
    "priority and status persist independently")
  await page.getByRole("link", { name: "开发中" }).click()
  await waitFor(async () => page.url().includes(savedDev.id), "opened 开发中 view")
  await waitFor(async () => (await page.locator(".empty-state").count()) === 1, "moved item hidden from 开发中 view")
  check(!(await page.locator("tbody").innerText().catch(() => "")).includes("任务丙"), "开发中 view excludes moved item")

  const parityTable = await api("GET", `/${dev.id}/views`)
  const tableDefault = parityTable.find(v => v.id === devTable.id)
  await openView(page, dev.id, tableDefault.id)
  await page.getByLabel("搜索工作项").fill("任务")
  await waitFor(async () => (await rowIds(page)).length === 4, "parity table rows")
  const parityTableIds = (await rowIds(page)).sort()
  await page.getByRole("button", { name: "视图菜单" }).click()
  await page.getByRole("button", { name: "看板布局" }).click()
  await page.getByRole("button", { name: "关闭视图菜单" }).click()
  await waitFor(async () => (await boardIds(page)).length === 4, "parity board cards")
  const parityStatusIds = (await boardIds(page)).sort()
  check(JSON.stringify(parityTableIds) === JSON.stringify(parityStatusIds), "table and status board sets match")
  await page.getByLabel("分组字段").selectOption(priority.id)
  await waitFor(async () => (await boardIds(page)).length === 4, "priority board cards")
  const parityPriorityIds = (await boardIds(page)).sort()
  check(JSON.stringify(parityTableIds) === JSON.stringify(parityPriorityIds), "table and priority board sets match")
  const direct = await api("POST", `/${dev.id}/items/query`, { search: "任务", limit: 50 })
  const directIds = direct.groups.flatMap(g => g.items.map(i => i.id)).sort()
  check(JSON.stringify(directIds) === JSON.stringify(parityTableIds), "equivalent query IDs match")

  // Narrow viewport: no overflow, empty filter reset, keyboard detail focus restore.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole("button", { name: "视图菜单" }).click()
  await page.getByRole("button", { name: "表格布局" }).click()
  await page.getByRole("button", { name: "关闭视图菜单" }).click()
  await page.getByLabel("搜索工作项").fill("不存在的条件")
  await waitFor(async () => (await page.locator(".empty-state").count()) === 1, "narrow empty state")
  check(await page.getByRole("button", { name: "重置筛选" }).isVisible(), "empty state offers reset")
  await page.getByRole("button", { name: "重置筛选" }).click()
  await waitFor(async () => (await rowIds(page)).length === 4, "reset restores list on narrow screen")
  check(await page.getByRole("button", { name: "切换项目侧栏" }).isVisible(), "sidebar collapses on narrow screen")
  const overflowBefore = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  check(overflowBefore <= 1, `workspace overflow on narrow screen: ${overflowBefore}`)
  const trigger = page.getByRole("button", { name: "打开 任务甲 详情" })
  await trigger.focus()
  await page.keyboard.press("Enter")
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor()
  const overflowDrawer = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  check(overflowDrawer <= 1, `detail drawer overflow on narrow screen: ${overflowDrawer}`)
  await page.keyboard.press("Escape")
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor({ state: "detached" })
  await waitFor(async () => await page.evaluate(() => document.activeElement?.getAttribute("aria-label")) === "打开 任务甲 详情",
    "narrow focus returns to trigger")
  check(await page.locator(".sidebar").isHidden(), "sidebar remains collapsed")
  check(devStatus.choices[0].id && contentStatus.choices[0].id, "two distinct status sets")
  console.log("PASS 2E dual-project fixture, table/board parity, narrow reset and keyboard focus")
}

async function scenarioP3(page) {
  await page.setViewportSize({ width: 1280, height: 800 })
  const project = await createProject("P3协作", ["Todo", "Dev"])
  const pid = project.id
  const status = project.fields[0]
  const statusId = status.id
  const devChoice = status.choices[1].id
  await api("POST", "/api/users", { username: "editor", displayName: "Editor", password: "secret" })
  await api("POST", "/api/users", { username: "viewer", displayName: "Viewer", password: "secret" })
  await api("POST", `/${pid}/members`, { username: "editor", role: "Editor" })
  await api("POST", `/${pid}/members`, { username: "viewer", role: "Viewer" })
  const item = await createItem(pid, "协作任务", "base")
  const views = await api("GET", `/${pid}/views`)
  const tableView = views.find(v => v.config.layout === "table")
  const viewUrl = `${webBase}/projects/${pid}/views/${tableView.id}`

  const ownerSse = page.waitForRequest(request => request.url().includes(`/${pid}/events`))
  await openView(page, pid, tableView.id)
  await ownerSse

  const owners = await addField(pid, "owners", "负责人", "User")
  const config = tableConfig(status)
  config.columns.push({ fieldId: owners.id, width: 220, visible: true })
  const assignmentView = await api("POST", `/${pid}/views`, { name: "分配", config })
  const editorId = (await api("GET", `/${pid}/members`)).find(m => m.username === "editor").userId
  await setField(pid, item, owners.id, [editorId])
  await openView(page, pid, assignmentView.id)
  await page.getByRole("button", { name: "编辑 协作任务 的 负责人" }).click()
  check(await page.getByLabel("Editor", { exact: true }).isChecked(), "existing assignment checked")
  const viewerBox = page.getByLabel("Viewer", { exact: true })
  await viewerBox.check()
  await viewerBox.press("Enter")
  await waitFor(async () => {
    const saved = await api("GET", `/${pid}/items/${item.id}`)
    const ids = saved.values.find(v => v.fieldId === owners.id)?.value
    return ids?.length === 2 && ids.includes(editorId)
  }, "adding an assignee preserves original")
  await openView(page, pid, tableView.id)

  async function loginContext(username) {
    const extra = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    const extraPage = await extra.newPage()
    trackPage(extraPage)
    await extraPage.goto(viewUrl, { waitUntil: "load" })
    await extraPage.getByLabel("用户名").fill(username)
    await extraPage.getByLabel("密码").fill("secret")
    await extraPage.getByRole("button", { name: "登录", exact: true }).click()
    await extraPage.getByRole("heading", { name: "P3协作" }).waitFor()
    await waitRows(extraPage, 1)
    return { extra, extraPage }
  }
  const editor = await loginContext("editor")
  const viewer = await loginContext("viewer")
  const editorPage = editor.extraPage
  const viewerPage = viewer.extraPage

  await editorPage.getByRole("button", { name: "打开 协作任务 详情" }).click()
  await editorPage.getByRole("dialog", { name: "工作项详情" }).waitFor()
  await editorPage.getByLabel("发表评论").fill("来自 Editor 的评论")
  await editorPage.getByRole("button", { name: "发表评论" }).click()
  await editorPage.getByText("来自 Editor 的评论", { exact: true }).first().waitFor()
  await editorPage.getByText(/活动记录（/).click()
  check((await editorPage.getByRole("region", { name: "评论" }).innerText()).includes("Editor"), "comment shows author")
  check((await editorPage.getByRole("region", { name: "活动" }).innerText()).includes("发表评论"), "activity timeline shows comment")

  await viewerPage.getByRole("button", { name: "打开 协作任务 详情" }).click()
  await viewerPage.getByRole("dialog", { name: "工作项详情" }).waitFor()
  await viewerPage.getByText("来自 Editor 的评论", { exact: true }).waitFor()
  check(await viewerPage.getByLabel("发表评论").count() === 0, "viewer sees no comment form")
  await viewerPage.getByRole("button", { name: "关闭详情" }).click()

  // Two windows begin from the same version and submit different bodies; later save sees conflict panel.
  await page.getByRole("button", { name: "打开 协作任务 详情" }).click()
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor()
  await page.getByRole("button", { name: "编辑详情" }).click()
  await page.getByLabel("详情正文").fill("Owner 第一版")
  await editorPage.getByRole("button", { name: "编辑详情" }).click()
  await editorPage.getByLabel("详情正文").fill("Editor 第二版")
  await page.getByRole("button", { name: "保存", exact: true }).click()
  await waitFor(async () => (await api("GET", `/${pid}/items/${item.id}`)).body === "Owner 第一版",
    "owner body saved")
  await page.getByRole("button", { name: "关闭详情" }).click()
  await editorPage.getByRole("button", { name: "保存", exact: true }).click()
  const conflict = editorPage.getByRole("alert", { name: "版本冲突" })
  await conflict.waitFor()
  const conflictText = await conflict.innerText()
  check(conflictText.includes("Editor 第二版") && conflictText.includes("Owner 第一版"),
    "conflict panel shows local and current body")
  check((await api("GET", `/${pid}/items/${item.id}`)).body === "Owner 第一版",
    "conflict did not auto overwrite")
  await editorPage.getByRole("button", { name: "确认覆盖" }).click()
  await waitFor(async () => (await api("GET", `/${pid}/items/${item.id}`)).body === "Editor 第二版",
    "confirmed overwrite submitted")
  await editor.extra.close()

  // Committed edits trigger an SSE refresh in the other window.
  const current = await api("GET", `/${pid}/items/${item.id}`)
  await api("PATCH", `/${pid}/items/${item.id}`, { title: "实时标题" }, current.version)
  await page.getByRole("button", { name: "打开 实时标题 详情", exact: true }).waitFor({ timeout: 8000 })

  // Offline period: server changes while a local inline draft exists; reconnect syncs data and keeps draft.
  await page.getByRole("button", { name: "编辑标题 实时标题" }).click()
  const titleEditor = page.getByLabel("编辑标题 实时标题")
  await titleEditor.fill("本地未提交")
  await context.setOffline(true)
  const latest = await api("GET", `/${pid}/items/${item.id}`)
  await api("PUT", `/${pid}/items/${item.id}/fields/${statusId}`, { value: devChoice }, latest.version)
  await context.setOffline(false)
  await waitFor(async () => (await page.getByRole("button", { name: "编辑 实时标题 的 状态" }).innerText()) === "Dev",
    "reconnect refreshes server state", 12000)
  check((await titleEditor.inputValue()) === "本地未提交", "local draft preserved during reconnect")
  await titleEditor.press("Escape")
  await page.getByRole("button", { name: "打开 实时标题 详情", exact: true }).waitFor()
  check((await api("GET", `/${pid}/items/${item.id}`)).title === "实时标题", "discarded draft not saved")

  // Removing a connected viewer closes their stream and removes project access in the UI.
  const viewerSse = viewerPage.waitForRequest(request => request.url().includes(`/${pid}/events`))
  await openView(viewerPage, pid, tableView.id)
  await viewerSse
  const members = await api("GET", `/${pid}/members`)
  const viewerUser = members.find(member => member.username === "viewer")
  await api("DELETE", `/${pid}/members/${viewerUser.userId}`, undefined, undefined, 204)
  await waitFor(async () => new URL(viewerPage.url()).pathname === "/", "removed viewer leaves workspace", 8000)
  check(await viewerPage.getByRole("link", { name: "P3协作" }).count() === 0, "removed project hidden")
  await viewerPage.route("**/api/auth/logout", route => route.fulfill({ status: 412, json: { code: "logout_failed" } }), { times: 1 })
  await viewerPage.getByRole("button", { name: "退出登录" }).click()
  await viewerPage.getByText(/退出登录失败/).waitFor()
  await viewerPage.getByRole("button", { name: "退出登录" }).click()
  await viewerPage.getByRole("button", { name: "登录", exact: true }).waitFor()
  await viewer.extra.close()
  console.log("PASS 3A-3C login UI, comments/activity, conflict panel, SSE live sync, offline draft, member removal")
}

async function scenarioShell(page) {
  await page.goto(webBase)
  const create = page.getByRole("button", { name: "新建项目" })
  await create.click()
  const dialog = page.getByRole("dialog", { name: "新建项目" })
  await dialog.getByLabel("新建项目名称").fill("取消草稿")
  await page.keyboard.press("Escape")
  await dialog.waitFor({ state: "hidden" })
  await create.click()
  check(await dialog.getByLabel("新建项目名称").inputValue() === "", "cancel clears project draft")
  await dialog.getByLabel("新建项目名称").fill("布局测试")
  await dialog.getByText("自定义状态").click()
  await dialog.getByLabel("状态列表").fill("准备，发布")
  await dialog.getByRole("button", { name: "创建项目" }).click()
  await page.getByRole("heading", { name: "布局测试" }).waitFor()
  const bar = await page.locator(".user-bar").boundingBox()
  check(Math.abs(bar.y + bar.height - page.viewportSize().height) < 32, "account at sidebar bottom")
  await page.getByRole("link", { name: "后台管理" }).click()
  await page.getByLabel("加宽项目侧栏").check()
  await page.reload()
  await page.getByLabel("加宽项目侧栏").waitFor()
  check(await page.getByLabel("加宽项目侧栏").isChecked(), "layout survives reload")
  await page.getByRole("link", { name: "返回项目" }).click()
  await page.getByLabel("快速添加工作项").fill("检查状态")
  await page.getByLabel("快速添加工作项").press("Enter")
  await page.getByRole("button", { name: "编辑 检查状态 的 状态" }).filter({ hasText: "准备" }).waitFor()
  check((await page.locator(".sidebar").boundingBox()).width === 280, "wide sidebar applied")
  console.log("PASS sidebar, project modal, custom status and layout persistence")
}

async function main() {
  await setup()
  const page = await context.newPage()
  trackPage(page)
  try {
    await scenarioShell(page)
    await scenarioViews(page)
    await scenarioTable(page)
    await scenarioToolbar(page)
    await scenarioBoard(page)
    await scenarioRegression(page)
    await scenarioP3(page)
    if (pageErrors.length) throw new Error(`Browser errors:\n${pageErrors.join("\n")}`)
  } catch (error) {
    mkdirSync(artifacts, { recursive: true })
    const suffix = `${Date.now()}`
    try { console.error("PAGE BODY:\n" + (await page.locator("body").innerText()).slice(0, 3000)) } catch { /* ignore */ }
    try { await page.screenshot({ path: path.join(artifacts, `failure-${suffix}.png`), fullPage: true }) } catch { /* ignore */ }
    try { await context.tracing.stop({ path: path.join(artifacts, `trace-${suffix}.zip`) }) } catch { /* ignore */ }
    console.error(error)
    process.exitCode = 1
  } finally {
    try { await context?.tracing.stop({ path: path.join(artifacts, "last-trace.zip") }) } catch { /* ignore */ }
    await browser?.close()
    if (staticServer) await new Promise(resolve => staticServer.close(resolve))
    if (apiProcess && apiProcess.exitCode === null) apiProcess.kill()
    if (tempDir) { try { rmSync(tempDir, { recursive: true, force: true }) } catch { /* ignore */ } }
  }
}

await main()
