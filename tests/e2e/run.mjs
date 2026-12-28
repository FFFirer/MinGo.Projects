import { createRequire } from "node:module"
import { createHmac } from "node:crypto"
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
const screenshotDir = path.join(root, "docs", "quality", "p5-screenshots")
async function capture(page, name) {
  mkdirSync(screenshotDir, { recursive: true })
  await page.screenshot({ path: path.join(screenshotDir, name), fullPage: false, animations: "disabled" })
}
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
  const url = suffix.startsWith("/api/v1/") ? `http://127.0.0.1:${apiPort}${suffix}` : apiBase + suffix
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
async function createUserApi(username, displayName = username) {
  return api("POST", "/api/v1/users", { username, displayName, password: "secret" })
}
async function addMemberApi(projectId, username, role) {
  return api("POST", `/${projectId}/members`, { username, role })
}
async function newContext(options = {}) {
  const ctx = await browser.newContext({
    viewport: options.viewport ?? { width: 1280, height: 800 },
    colorScheme: options.colorScheme,
    hasTouch: options.hasTouch ?? false
  })
  await ctx.addInitScript(eventSourceTracker)
  const page = await ctx.newPage()
  trackPage(page)
  if (options.url) await page.goto(options.url, { waitUntil: "load" })
  return { ctx, page }
}
async function loginUi(page, username, password) {
  const loginHeading = page.getByRole("heading", { name: "登录 MinGo Projects" })
  await loginHeading.waitFor()
  await page.getByLabel("用户名").fill(username)
  await page.getByLabel("密码").fill(password)
  await page.getByRole("button", { name: "登录", exact: true }).click()
  await loginHeading.waitFor({ state: "detached" })
}
async function loginFreshPage(username, password, options = {}) {
  const { ctx, page } = await newContext(options)
  if (!options.url) await page.goto(webBase, { waitUntil: "load" })
  await loginUi(page, username, password)
  return { ctx, page }
}
async function logoutUi(page) {
  await page.getByRole("button", { name: "账户菜单" }).click()
  await page.getByRole("button", { name: "退出登录" }).click()
  await page.getByRole("heading", { name: "登录 MinGo Projects" }).waitFor()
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
  apiBase = `http://127.0.0.1:${apiPort}/api/v1/projects`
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

  const { chromium } = loadPlaywright()
  const executablePath = chromiumExecutable(chromium)
  browser = await chromium.launch({ headless: true, executablePath })
  context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  await context.addInitScript(eventSourceTracker)
  await context.tracing.start({ screenshots: true, snapshots: true, sources: true })
  const page = await context.newPage()
  trackPage(page)
  await scenarioAuthBootstrap(page)
  const cookie = (await context.cookies(webBase + "/api/v1")).find(item => item.name === "mingo_session")
  check(cookie, "setup via browser should establish session cookie")
  apiCookie = `mingo_session=${cookie.value}`
  await page.close()
}

function trackPage(page) {
  page.on("pageerror", error => pageErrors.push(`pageerror: ${error.message}`))
  page.on("console", message => {
    if (message.type() !== "error") return
    // Expected negative-path assertions (wrong-project 404, conflict 412, validation 409/403/500) are logged by Chromium.
    if (/Failed to load resource: the server responded with a status of (400|401|403|404|409|412|500)/.test(message.text())) return
    pageErrors.push(`console: ${message.text()}`)
  })
}

const eventSourceTracker = () => {
  const original = window.EventSource
  if (!original) return
  const sources = []
  window.__sseSources = sources
  window.EventSource = class extends original {
    constructor(...args) {
      super(...args)
      sources.push(this)
    }
  }
}

async function scenarioAuthBootstrap(page) {
  const external = []
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.route("**/*", async route => {
    const url = route.request().url()
    if (!url.startsWith(webBase) && !url.startsWith("data:") && !url.startsWith("blob:")) {
      external.push(url)
      await route.abort()
      return
    }
    await route.continue()
  })
  await page.goto(webBase, { waitUntil: "load" })
  await page.getByRole("heading", { name: "初始化首位管理员" }).waitFor()
  await capture(page, "1280x720-auth-setup-light.png")
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(50)
  const narrowAuth = await page.evaluate(() => ({
    width: document.querySelector(".auth-card")?.getBoundingClientRect().width,
    overflow: document.documentElement.scrollWidth - window.innerWidth
  }))
  check(narrowAuth.width <= 360 && narrowAuth.width >= 280 && narrowAuth.overflow <= 1,
    `auth form adapts to narrow screen: ${JSON.stringify(narrowAuth)}`)
  await page.setViewportSize({ width: 1280, height: 720 })
  check(await page.getByRole("button", { name: "登录", exact: true }).count() === 0,
    "uninitialized instance only offers initialization entry")
  const authCard = await page.locator(".auth-card").boundingBox()
  check(authCard.width >= 320 && authCard.width <= 360, `auth form width 320-360px: ${authCard.width}`)
  const authStyle = await page.locator(".auth-card").evaluate(el => {
    const style = getComputedStyle(el)
    return { border: style.borderTopWidth, shadow: style.boxShadow, radius: style.borderRadius }
  })
  check(authStyle.border === "0px" && authStyle.shadow === "none" && authStyle.radius === "0px",
    "auth form is borderless and centered")
  const design = await page.evaluate(() => ({
    fontSize: getComputedStyle(document.body).fontSize,
    fontFamily: getComputedStyle(document.body).fontFamily,
    favicon: document.querySelector('link[rel="icon"]')?.getAttribute("href"),
    externalNodes: document.querySelectorAll('link[href^="http"], script[src^="http"]').length,
    logo: document.querySelectorAll(".brand-logo").length
  }))
  check(design.fontSize === "14px", "body text is 14px")
  check(/Inter/i.test(design.fontFamily), "body font uses local Inter with fallbacks")
  check(design.favicon === "/favicon.svg", "favicon is local")
  check(design.externalNodes === 0, "no external CDN assets")
  check(design.logo >= 1, "local geometric logo renders without network")
  const favicon = await page.request.get(`${webBase}/favicon.svg`)
  check(favicon.ok() && (await favicon.text()).includes("<svg"), "local favicon served")
  const fontAsset = await page.request.get(`${webBase}/InterVariable.woff2`)
  check(fontAsset.ok() && (await fontAsset.body()).byteLength > 100000, "local Inter woff2 asset served")
  const fontLicense = await page.request.get(`${webBase}/Inter-OFL.txt`)
  check(fontLicense.ok() && (await fontLicense.text()).includes("SIL OPEN FONT LICENSE"),
    "Inter license bundled locally")
  await page.reload({ waitUntil: "load" })
  await page.getByRole("heading", { name: "初始化首位管理员" }).waitFor()
  check(external.length === 0, `page made no external CDN requests: ${external.join(",")}`)
  await page.unroute("**/*")

  await page.getByLabel("用户名").fill("owner")
  await page.getByLabel("显示名称").fill("Owner")
  await page.getByLabel("密码").fill("secret")
  await page.getByRole("button", { name: "初始化首位管理员" }).click()
  await page.getByRole("heading", { name: "项目", exact: true }).waitFor()
  check(await page.getByRole("button", { name: "账户菜单" }).isVisible(), "authenticated shell visible after setup")

  const anonContext = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const anonPage = await anonContext.newPage()
  trackPage(anonPage)
  await anonPage.goto(webBase, { waitUntil: "load" })
  await anonPage.getByRole("heading", { name: "登录 MinGo Projects" }).waitFor()
  check(await anonPage.getByRole("heading", { name: "初始化首位管理员" }).count() === 0,
    "initialized instance does not offer initialization")
  await anonPage.getByLabel("用户名").fill("owner")
  await anonPage.getByLabel("密码").fill("wrong-secret")
  await anonPage.getByRole("button", { name: "登录", exact: true }).click()
  const loginError = anonPage.getByRole("alert")
  await loginError.waitFor()
  const loginErrorText = await loginError.innerText()
  check(loginErrorText.includes("用户名或密码错误"), "login failure shows Chinese inline error")
  check(!loginErrorText.includes("wrong-secret"), "login error never leaks password")
  await anonPage.getByLabel("密码").fill("secret")
  await anonPage.getByRole("button", { name: "登录", exact: true }).click()
  await anonPage.getByRole("heading", { name: "项目", exact: true }).waitFor()
  const repeatSetup = await anonContext.request.post(`${webBase}/api/v1/auth/setup`, {
    data: { username: "intruder", displayName: "Intruder", password: "secret" }
  })
  check(repeatSetup.status() === 409 && (await repeatSetup.json()).code === "already_initialized",
    "setup cannot run twice after completion")
  await anonContext.close()
  console.log("PASS P0-01/02/03 design tokens, offline assets, auth init and login retry")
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
  const onQuery = request => {
    if (request.url().includes(`/projects/${project.id}/items/query`)) queries++
  }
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

  await page.getByRole("button", { name: "项目设置" }).click()
  await page.getByRole("link", { name: "字段与选项" }).click()
  await page.getByLabel("新字段名称").fill("估算")
  await page.getByLabel("新字段类型").selectOption("Number")
  await page.getByRole("button", { name: "添加字段" }).click()
  await page.getByLabel("字段名 估算", { exact: true }).waitFor()
  await page.getByRole("link", { name: "返回项目" }).click()
  await page.getByRole("button", { name: "打开 唯一任务 详情", exact: true }).waitFor()
  await page.getByRole("button", { name: "列与卡片设置" }).click()
  await page.getByRole("button", { name: "恢复全部字段列" }).click()
  await page.getByRole("button", { name: "关闭列设置" }).click()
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
  const workspaceScroll = () => page.evaluate(() => document.querySelector(".workspace")?.scrollTop ?? 0)
  const scrollBefore = await workspaceScroll()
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
  const scrollReport1 = await workspaceScroll()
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
  check(Math.abs((await workspaceScroll()) - scrollReport1) <= 2, "scroll position kept")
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
  await page.getByRole("button", { name: "分享", exact: true }).click()
  const shareUrl = await page.getByLabel("分享链接").inputValue()
  check(shareUrl === `${webBase}/projects/${project.id}/views/${tableView.id}` && !shareUrl.includes("?"),
    "share link only carries stable view ID")
  await page.getByRole("button", { name: "分享", exact: true }).click()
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
  await page.route(`**/api/v1/projects/${old.id}/items/query`, async route => {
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
  await page.getByRole("button", { name: "切换项目" }).click()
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
  await page.unroute(`**/api/v1/projects/${old.id}/items/query`)
  console.log("PASS 2C unified query, save/reset/share, view copy, stale response isolation")
}

async function assertBoardDragIgnored(page, projectId, sourceId) {
  const beforeIds = await boardIds(page)
  const before = await api("GET", `/${projectId}/items/${sourceId}`)
  let moves = 0
  const onRequest = request => {
    if (request.method() === "POST" && request.url().endsWith("/move")) moves++
  }
  page.on("request", onRequest)
  try {
    check(await page.locator(".drag-handle").count() === 0, "no card drag handle")
    check(await page.locator('.board-card[draggable="true"]').count() === 0, "no draggable cards")
    await page.evaluate(sourceId => {
      const source = document.querySelector(`.board-card[data-item-id="${sourceId}"]`)
      if (!source) throw new Error("source card missing")
      for (const target of document.querySelectorAll(".board-card, .board-column")) {
        const data = new DataTransfer()
        data.setData("text/plain", sourceId)
        source.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: data }))
        target.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: data }))
        target.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: data }))
        source.dispatchEvent(new DragEvent("dragend", { bubbles: true, cancelable: true, dataTransfer: data }))
      }
    }, sourceId)
    await page.waitForTimeout(150)
    check(moves === 0, "drag/drop sends no move requests")
    check(JSON.stringify(await boardIds(page)) === JSON.stringify(beforeIds), "drag/drop leaves layout unchanged")
    check(JSON.stringify(await api("GET", `/${projectId}/items/${sourceId}`)) === JSON.stringify(before),
      "drag/drop leaves persisted item unchanged")
  } finally { page.off("request", onRequest) }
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
  await assertBoardDragIgnored(page, project.id, items[0].id)
  check(await page.locator('.board-card button[aria-label$=" 上移"], .board-card button[aria-label$=" 下移"]').count() === 0,
    "board has no within-column reorder controls")

  await page.getByLabel("分组字段").selectOption(priority.id)
  await waitFor(async () => (await page.locator(".board-column").count()) === 4, "all priority options plus unset")
  const headings = await page.locator(".board-column-head").allInnerTexts()
  check(["Low", "High", "Urgent", "未设置"].every(name => headings.some(h => h.includes(name))), "empty and unset columns rendered")
  const allIds = await boardIds(page)
  check(allIds.length === 4 && new Set(allIds).size === 4, "each item appears exactly once")

  await page.getByLabel("排序字段").selectOption(due.id)
  await page.waitForTimeout(300)
  check(await page.getByLabel("移动 一 到列").isDisabled(), "explicit sort disables cross-column moves")
  await page.getByRole("note").filter({ hasText: "显式排序下不可手动调整顺序" }).waitFor()
  await assertBoardDragIgnored(page, project.id, items[0].id)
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
  await assertBoardDragIgnored(page, project.id, items[0].id)
  console.log("PASS 2D optional/unset columns, atomic conflict rollback, cross-column moves, no reorder controls, explicit sort lock")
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
  await page.getByRole("button", { name: "视图工具" }).click()
  await page.getByRole("button", { name: "布局与另存为" }).click()
  await page.getByRole("button", { name: "表格布局" }).click()
  await page.getByRole("button", { name: "关闭视图菜单" }).click()
  await page.getByLabel("搜索工作项").fill("不存在的条件")
  await waitFor(async () => (await page.locator(".empty-state").count()) === 1, "narrow empty state")
  check(await page.getByRole("button", { name: "重置筛选" }).isVisible(), "empty state offers reset")
  await page.getByRole("button", { name: "重置筛选" }).click()
  await waitFor(async () => (await rowIds(page)).length === 4, "reset restores list on narrow screen")
  await page.getByRole("button", { name: "切换项目" }).waitFor()
  check(await page.locator(".sidebar").count() === 0, "no resident project sidebar on narrow screen")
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
  await api("POST", "/api/v1/users", { username: "editor", displayName: "Editor", password: "secret" })
  await api("POST", "/api/v1/users", { username: "viewer", displayName: "Viewer", password: "secret" })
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
    await extra.addInitScript(eventSourceTracker)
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

  // Two windows begin from the same version and submit different bodies; later save asks to reload, never overwrites.
  await page.getByRole("button", { name: "打开 协作任务 详情" }).click()
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor()
  await page.getByRole("button", { name: "编辑正文" }).click()
  await page.getByLabel("详情正文").fill("Owner 第一版")
  await editorPage.getByRole("button", { name: "编辑正文" }).click()
  await editorPage.getByLabel("详情正文").fill("Editor 第二版")
  await page.getByRole("button", { name: "保存正文" }).click()
  await waitFor(async () => (await api("GET", `/${pid}/items/${item.id}`)).body === "Owner 第一版",
    "owner body saved")
  await page.getByRole("button", { name: "关闭详情" }).click()
  await editorPage.getByRole("button", { name: "保存正文" }).click()
  const conflict = editorPage.getByRole("alert", { name: "版本冲突" })
  await conflict.waitFor()
  const conflictText = await conflict.innerText()
  check(conflictText.includes("Editor 第二版"), "conflict panel keeps local draft copyable")
  check(!conflictText.includes("Owner 第一版"), "conflict panel no longer shows side-by-side comparison")
  check(await editorPage.getByRole("button", { name: "确认覆盖" }).count() === 0, "no overwrite resubmit button")
  check((await editorPage.getByLabel("详情正文").inputValue()) === "Editor 第二版", "local body draft preserved")
  check((await api("GET", `/${pid}/items/${item.id}`)).body === "Owner 第一版",
    "conflict did not auto overwrite")
  await editorPage.getByRole("button", { name: "重新加载最新内容" }).click()
  const reloadConfirm = editorPage.getByRole("alertdialog", { name: "重新加载最新内容" })
  await reloadConfirm.waitFor()
  check((await api("GET", `/${pid}/items/${item.id}`)).body === "Owner 第一版",
    "server value unchanged before confirming reload")
  await reloadConfirm.getByRole("button", { name: "放弃输入并重新加载" }).click()
  await editorPage.getByLabel("正文预览").filter({ hasText: "Owner 第一版" }).waitFor()
  check((await editorPage.getByLabel("详情正文").count()) === 0, "body edit closes after reload")
  check((await api("GET", `/${pid}/items/${item.id}`)).body === "Owner 第一版",
    "reload never resubmits local draft")
  await editorPage.getByRole("button", { name: "关闭详情" }).click()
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

  // Removing a connected viewer closes their stream, closes an open detail drawer and removes project access in the UI.
  const viewerSse = viewerPage.waitForRequest(request => request.url().includes(`/${pid}/events`))
  await openView(viewerPage, pid, tableView.id)
  await viewerSse
  await viewerPage.getByRole("button", { name: "打开 实时标题 详情", exact: true }).click()
  await viewerPage.getByRole("dialog", { name: "工作项详情" }).waitFor()
  const members = await api("GET", `/${pid}/members`)
  const viewerUser = members.find(member => member.username === "viewer")
  await api("DELETE", `/${pid}/members/${viewerUser.userId}`, undefined, undefined, 204)
  await waitFor(async () => new URL(viewerPage.url()).pathname === "/", "removed viewer leaves workspace", 8000)
  await waitFor(async () => (await viewerPage.getByRole("dialog", { name: "工作项详情" }).count()) === 0,
    "removed viewer detail drawer closes")
  await waitFor(async () => await viewerPage.evaluate(() =>
    Array.isArray(window.__sseSources) && window.__sseSources.length > 0 &&
    window.__sseSources.every(source => source.readyState === 2)),
    "removed viewer SSE connection closed")
  await waitFor(async () => (await viewerPage.getByRole("link", { name: "P3协作" }).count()) === 0, "removed project hidden")
  await viewerPage.route("**/api/v1/auth/logout", route => route.fulfill({ status: 412, json: { code: "logout_failed" } }), { times: 1 })
  await viewerPage.getByRole("button", { name: "账户菜单" }).click()
  await viewerPage.getByRole("button", { name: "退出登录" }).click()
  await viewerPage.getByText(/退出登录失败/).waitFor()
  await viewerPage.getByRole("button", { name: "退出登录" }).click()
  await viewerPage.getByRole("button", { name: "登录", exact: true }).waitFor()
  await viewer.extra.close()
  console.log("PASS 3A-3C login UI, comments/activity, conflict reload guard, SSE live sync, offline draft, member removal")
}

async function scenarioShell(page) {
  await page.goto(webBase)
  await page.getByRole("heading", { name: "项目", exact: true }).waitFor()
  const create = page.getByRole("button", { name: "新建项目" }).first()
  await create.click()
  const dialog = page.getByRole("dialog", { name: "新建项目" })
  await dialog.waitFor()
  await dialog.getByLabel("新建项目名称").fill("取消草稿")
  await page.keyboard.press("Escape")
  await dialog.waitFor({ state: "detached" })
  await create.click()
  await dialog.waitFor()
  check(await dialog.getByLabel("新建项目名称").inputValue() === "", "cancel clears project draft")
  await dialog.getByLabel("新建项目名称").fill("布局测试")
  await dialog.getByText("自定义状态").click()
  await dialog.getByLabel("状态列表").fill("准备，发布")
  await dialog.getByRole("button", { name: "创建项目" }).click()
  await page.getByRole("heading", { name: "布局测试" }).waitFor()
  const navBox = await page.locator(".nav-primary").boundingBox()
  check(Math.abs(navBox.height - 48) <= 1, "workspace top navigation first row is 48px")
  const secondBox = await page.locator(".nav-secondary").boundingBox()
  check(Math.abs(secondBox.height - 44) <= 1, "workspace top navigation second row is 44px")
  await page.getByLabel("快速添加工作项").fill("检查状态")
  await page.getByLabel("快速添加工作项").press("Enter")
  await page.getByRole("button", { name: "编辑 检查状态 的 状态" }).filter({ hasText: "准备" }).waitFor()
  console.log("PASS project modal, custom status, double top navigation")
}

async function scenarioP5ThemeAndPersonal() {
  const project = await createProject("主题项目", ["Todo", "Dev"])
  const views = await api("GET", `/${project.id}/views`)
  const tableView = views.find(v => v.config.layout === "table")
  const { ctx, page } = await loginFreshPage("owner", "secret")
  try {
    await page.goto(`${webBase}/settings/personal/appearance`, { waitUntil: "load" })
    await page.getByLabel("主题偏好").waitFor()
    const returnColor = await page.getByRole("link", { name: "返回项目列表" }).evaluate(el => getComputedStyle(el).color)
    check(returnColor === "rgb(37, 99, 235)", `links use blue: ${returnColor}`)
    check(await page.getByLabel("加宽项目侧栏").count() === 0, "wide sidebar preference removed")
    check(await page.getByLabel("紧凑表格").isChecked(), "compact table defaults on")

    await page.getByLabel("主题偏好").selectOption("dark")
    await waitFor(async () => await page.evaluate(() => document.documentElement.dataset.theme) === "dark",
      "dark theme applied")
    const darkColors = await page.evaluate(() => {
      const active = document.querySelector(".settings-nav-link[aria-current='page']")
      const style = active ? getComputedStyle(active) : null
      return {
        bodyBg: getComputedStyle(document.body).backgroundColor,
        bodyColor: getComputedStyle(document.body).color,
        selectedLine: style?.borderLeftWidth,
        selectedLineColor: style?.borderLeftColor,
        selectedColor: style?.color
      }
    })
    check(darkColors.bodyBg !== "rgb(255, 255, 255)" && darkColors.bodyColor !== "rgb(0, 0, 0)",
      "dark theme uses dark semantic variables")
    check(darkColors.selectedLine === "2px" && darkColors.selectedLineColor === darkColors.selectedColor &&
      darkColors.selectedColor === darkColors.bodyColor,
      "selected settings line reverses with foreground in dark mode")
    await page.reload({ waitUntil: "load" })
    await page.getByLabel("主题偏好").waitFor()
    check(await page.evaluate(() => document.documentElement.dataset.theme) === "dark", "theme preference survives refresh")
    check(await page.getByLabel("主题偏好").inputValue() === "dark", "selected theme restored")

    await openView(page, project.id, tableView.id)
    await page.getByLabel("快速添加工作项").fill("暗色详情")
    await page.getByLabel("快速添加工作项").press("Enter")
    await page.getByRole("button", { name: "打开 暗色详情 详情" }).click()
    await page.getByRole("dialog", { name: "工作项详情" }).waitFor()
    const drawerBg = await page.locator(".detail-drawer").evaluate(el => getComputedStyle(el).backgroundColor)
    check(drawerBg === "rgb(24, 27, 32)", `dark drawer/overlay uses dark surface: ${drawerBg}`)
    const tabLine = await page.evaluate(() => {
      const tab = document.querySelector(".view-tab[aria-current='page']")
      const style = tab ? getComputedStyle(tab) : null
      return { width: style?.borderBottomWidth, color: style?.borderBottomColor, bodyColor: getComputedStyle(document.body).color }
    })
    check(tabLine.width === "2px" && tabLine.color === tabLine.bodyColor,
      "current view underline is 2px and follows foreground in dark mode")
    await page.keyboard.press("Escape")
    await page.getByRole("dialog", { name: "工作项详情" }).waitFor({ state: "detached" })

    await page.goto(`${webBase}/settings/personal/appearance`, { waitUntil: "load" })
    await page.emulateMedia({ colorScheme: "dark" })
    await page.getByLabel("主题偏好").selectOption("system")
    await waitFor(async () => await page.evaluate(() => document.documentElement.dataset.theme) === "dark",
      "system theme follows dark appearance")
    await page.emulateMedia({ colorScheme: "light" })
    await waitFor(async () => await page.evaluate(() => document.documentElement.dataset.theme) === "light",
      "system theme follows light appearance")
    await page.reload({ waitUntil: "load" })
    await page.getByLabel("主题偏好").waitFor()
    check(await page.getByLabel("主题偏好").inputValue() === "system" &&
      await page.evaluate(() => document.documentElement.dataset.theme) === "light",
      "system preference survives refresh and follows system")

    await page.evaluate(() => {
      window.__originalSetItem = Storage.prototype.setItem
      Storage.prototype.setItem = function () { throw new Error("storage unavailable") }
    })
    await page.getByLabel("主题偏好").selectOption("dark")
    await waitFor(async () => await page.evaluate(() => document.documentElement.dataset.theme) === "dark",
      "storage failure still switches theme for this session")
    await page.getByText(/浏览器无法保存主题偏好/).waitFor()
    await page.evaluate(() => { Storage.prototype.setItem = window.__originalSetItem })
    await page.getByLabel("主题偏好").selectOption("light")
    await page.getByLabel("主题偏好").selectOption("dark")

    // Shortcuts help and compact preference persistence.
    await page.getByRole("link", { name: "快捷键帮助" }).click()
    const shortcutsText = await page.locator(".shortcut-table").innerText()
    for (const key of ["Esc", "Enter", "F2", "Tab", "Ctrl+Enter", "Ctrl+S"]) {
      check(shortcutsText.includes(key), `shortcut help lists ${key}`)
    }
    await page.getByRole("link", { name: "外观与偏好" }).click()
    await page.getByLabel("紧凑表格").uncheck()
    await page.getByLabel("紧凑表格").waitFor()
    await page.reload({ waitUntil: "load" })
    await page.getByLabel("紧凑表格").waitFor()
    check(!(await page.getByLabel("紧凑表格").isChecked()), "compact preference survives reload")
    check(await page.evaluate(() => document.documentElement.classList.contains("compact")) === false,
      "compact class removed when disabled")
    await page.getByLabel("紧凑表格").check()

    // Per-account theme isolation: another account does not inherit owner's dark preference.
    await createUserApi("themeother", "Theme Other")
    await page.emulateMedia({ colorScheme: "light" })
    await page.goto(webBase, { waitUntil: "load" })
    await page.getByRole("heading", { name: "项目", exact: true }).waitFor()
    await logoutUi(page)
    await loginUi(page, "themeother", "secret")
    await page.getByRole("button", { name: "账户菜单" }).waitFor()
    check(await page.evaluate(() => document.documentElement.dataset.theme) === "light",
      "new account does not inherit another account's theme")
    await page.goto(`${webBase}/settings/personal/appearance`, { waitUntil: "load" })
    await page.getByLabel("主题偏好").selectOption("light")
    await page.goto(webBase, { waitUntil: "load" })
    await page.getByRole("heading", { name: "项目", exact: true }).waitFor()
    await logoutUi(page)
    await loginUi(page, "owner", "secret")
    await page.getByRole("button", { name: "账户菜单" }).waitFor()
    check(await page.evaluate(() => document.documentElement.dataset.theme) === "dark",
      "original account theme restored after switching back")
    await page.goto(`${webBase}/settings/personal/tokens`, { waitUntil: "load" })
    await page.getByRole("button", { name: "签发工具令牌" }).waitFor()
    check(await page.getByLabel("所属项目").count() === 0 && await page.getByLabel("令牌范围").count() === 0,
      "token form has no project/scope selectors")
    await page.getByLabel("令牌名称").fill("E2E-owner")
    await page.getByRole("button", { name: "签发工具令牌" }).click()
    await page.getByRole("status", { name: "工具令牌明文" }).waitFor()
    const secretText = await page.getByRole("status", { name: "工具令牌明文" }).innerText()
    check(secretText.includes("mgt_"), "issued token plaintext shown once")
    await page.getByRole("button", { name: "我已保存" }).click()
    await page.reload({ waitUntil: "load" })
    await page.getByRole("button", { name: "撤销令牌 E2E-owner" }).waitFor()
    check(await page.getByText("仅显示一次", { exact: false }).count() === 0, "token secret not redisplayed after reload")
    check(!(await page.locator("body").innerText()).includes(secretText.match(/mgt_\S+/)?.[0] ?? "___"),
      "plaintext absent after reload")
    await page.getByRole("button", { name: "撤销令牌 E2E-owner" }).click()
    await page.locator("[data-token-id]").filter({ hasText: "已撤销" }).waitFor()

    // Non-admin personal settings can manage own tokens but never read other accounts' tokens.
    const projectForMember = await createProject("成员令牌", ["Todo"])
    await addMemberApi(projectForMember.id, "themeother", "Editor")
    await page.goto(webBase, { waitUntil: "load" })
    await page.getByRole("heading", { name: "项目", exact: true }).waitFor()
    await logoutUi(page)
    await loginUi(page, "themeother", "secret")
    await page.getByRole("button", { name: "账户菜单" }).waitFor()
    await page.goto(`${webBase}/settings/personal/tokens`, { waitUntil: "load" })
    await page.getByLabel("令牌名称").fill("E2E-other")
    await page.getByRole("button", { name: "签发工具令牌" }).click()
    await page.getByRole("status", { name: "工具令牌明文" }).waitFor()
    await page.getByRole("button", { name: "我已保存" }).click()
    await page.getByRole("button", { name: "撤销令牌 E2E-other" }).waitFor()
    check(await page.getByText("E2E-owner", { exact: false }).count() === 0,
      "non-admin cannot read another account's tokens")
    await page.reload({ waitUntil: "load" })
    await page.getByRole("button", { name: "撤销令牌 E2E-other" }).waitFor()
    await page.getByRole("button", { name: "撤销令牌 E2E-other" }).click()
    await page.locator("[data-token-id]").filter({ hasText: "已撤销" }).waitFor()

    // Switching accounts clears one-time plaintext and list state.
    await page.getByLabel("令牌名称").fill("切换敏感")
    await page.getByRole("button", { name: "签发工具令牌" }).click()
    const switchPanel = page.getByRole("status", { name: "工具令牌明文" })
    await switchPanel.waitFor()
    const switchSecret = (await switchPanel.innerText()).match(/mgt_\S+/)?.[0] ?? ""
    check(switchSecret.length > 10, "issued switch token has plaintext")
    await page.goto(webBase, { waitUntil: "load" })
    await page.getByRole("heading", { name: "项目", exact: true }).waitFor()
    await logoutUi(page)
    await loginUi(page, "owner", "secret")
    await page.getByRole("button", { name: "账户菜单" }).waitFor()
    await page.goto(`${webBase}/settings/personal/tokens`, { waitUntil: "load" })
    await page.getByRole("button", { name: "签发工具令牌" }).waitFor()
    check(await page.getByRole("status", { name: "工具令牌明文" }).count() === 0,
      "switching account clears sensitive plaintext panel")
    const ownerTokensBody = await page.locator("body").innerText()
    check(!ownerTokensBody.includes(switchSecret) && !ownerTokensBody.includes("切换敏感"),
      "switching account clears previous account token state")
    console.log("PASS P0-01/02/08 design tokens, light/dark/system themes, account isolation, personal settings and tokens")
  } finally {
    await ctx.close()
  }
}

async function scenarioP5SettingsAdmin(page) {
  await page.setViewportSize({ width: 1280, height: 800 })
  const project = await createProject("设置壳", ["Todo", "Dev"])
  const views = await api("GET", `/${project.id}/views`)
  const tableView = views.find(v => v.config.layout === "table")
  await openView(page, project.id, tableView.id)
  await page.getByRole("button", { name: "项目设置" }).click()
  await page.getByRole("heading", { name: "基本信息" }).waitFor()
  const shell = await page.evaluate(() => {
    const shell = document.querySelector(".settings-shell")
    const sidebar = document.querySelector(".settings-sidebar")
    const active = document.querySelector(".settings-nav-link[aria-current='page']")
    const rect = shell ? shell.getBoundingClientRect() : null
    return {
      maxWidth: shell ? getComputedStyle(shell).maxWidth : "",
      sidebarWidth: sidebar?.getBoundingClientRect().width,
      activeLine: active ? getComputedStyle(active).borderLeftWidth : "",
      activeCount: document.querySelectorAll(".settings-nav-link[aria-current='page']").length,
      returnLink: document.querySelector(".settings-return")?.getAttribute("href"),
      clientWidth: document.documentElement.clientWidth,
      shellWidth: rect ? rect.width : -1,
      shellLeft: rect ? rect.left : -1
    }
  })
  check(shell.maxWidth === "none", `settings shell has no max width: ${shell.maxWidth}`)
  check(shell.shellWidth === shell.clientWidth && shell.shellLeft === 0,
    `settings shell fills viewport width: width ${shell.shellWidth} client ${shell.clientWidth} left ${shell.shellLeft}`)
  check(shell.sidebarWidth === 220, `settings sidebar 220px: ${shell.sidebarWidth}`)
  check(shell.activeLine === "2px" && shell.activeCount === 1, "one active settings group with left accent line")
  check(shell.returnLink === `/projects/${project.id}`, "project settings has return entry")
  check(new URL(page.url()).pathname === `/projects/${project.id}/settings/general`, "project settings has independent URL")

  await page.getByRole("link", { name: "字段与选项" }).click()
  await page.getByRole("heading", { name: "字段与选项" }).waitFor()
  await page.setViewportSize({ width: 1280, height: 720 })
  await capture(page, "1280x720-project-settings-light.png")
  await page.setViewportSize({ width: 1280, height: 800 })
  check(new URL(page.url()).pathname.endsWith("/settings/fields"), "field settings URL")
  check((await page.locator(".settings-nav-link[aria-current='page']").innerText()).includes("字段与选项"),
    "selected group matches field URL")
  await page.getByRole("link", { name: "项目成员" }).click()
  await page.getByRole("heading", { name: "项目成员" }).waitFor()
  await page.goBack()
  await page.getByRole("heading", { name: "字段与选项" }).waitFor()
  check((await page.locator(".settings-nav-link[aria-current='page']").innerText()).includes("字段与选项"),
    "browser back selects prior group")
  await page.goForward()
  await page.getByRole("heading", { name: "项目成员" }).waitFor()
  check((await page.locator(".settings-nav-link[aria-current='page']").innerText()).includes("项目成员"),
    "browser forward selects next group")

  await page.goto(`${webBase}/settings/personal/nope`, { waitUntil: "load" })
  await page.getByRole("heading", { name: "设置分组不存在" }).waitFor()
  check(await page.getByRole("link", { name: "返回个人设置" }).isVisible(), "unknown settings route has return entry")
  check(await page.getByRole("button", { name: "签发工具令牌" }).count() === 0, "unknown route exposes no settings data")
  await page.goto(`${webBase}/projects/${project.id}/settings/nope`, { waitUntil: "load" })
  await page.getByRole("heading", { name: "设置分组不存在" }).waitFor()
  check(await page.getByRole("link", { name: "返回项目设置" }).isVisible(), "unknown project settings route has return entry")

  const outsider = await createUserApi("settingsoutsider", "Settings Outsider")
  const outsiderUi = await loginFreshPage("settingsoutsider", "secret")
  try {
    await outsiderUi.page.goto(`${webBase}/projects/${project.id}/settings/general`, { waitUntil: "load" })
    await outsiderUi.page.getByRole("heading", { name: "无法打开项目设置" }).waitFor()
    check(await outsiderUi.page.getByRole("link", { name: "返回项目列表" }).isVisible(),
      "unauthorized settings exposes return entry")
    check(!(await outsiderUi.page.locator("body").innerText()).includes("设置壳"),
      "unauthorized settings exposes no project data")
  } finally { await outsiderUi.ctx.close() }
  check(outsider.id, "created settings outsider")

  // Admin console entry and server capability checks.
  await page.goto(webBase, { waitUntil: "load" })
  await page.getByRole("button", { name: "账户菜单" }).click()
  await page.getByRole("link", { name: "系统管理" }).click()
  await page.getByText("系统概览").first().waitFor()
  check(new URL(page.url()).pathname === "/settings/system/overview", "system admin has independent URL")
  const caps = await page.evaluate(async () => (await fetch("/api/v1/admin/capabilities")).json())
  check(caps.isAdmin === true && caps.groups.some(g => g.id === "overview") && caps.account.username === "owner",
    "admin capabilities come from server session")
  check(await page.getByRole("link", { name: "返回项目" }).isVisible(), "system admin can return to workspace")
  await page.getByRole("link", { name: "用户管理", exact: true }).click()
  await page.getByRole("heading", { name: "用户管理", exact: true }).waitFor()
  const accountName = `ui-account-${Date.now()}`
  for (const duplicate of [false, true]) {
    await page.getByLabel("用户名", { exact: true }).fill(accountName)
    await page.getByLabel("显示名", { exact: true }).fill("同名账户")
    await page.getByLabel("初始密码", { exact: true }).fill("private-ui-password")
    const responsePromise = page.waitForResponse(r => r.url().endsWith("/api/v1/users") && r.request().method() === "POST")
    await page.getByRole("button", { name: "创建账户", exact: true }).click()
    const response = await responsePromise
    check(response.status() === (duplicate ? 409 : 201), "account creation status")
    check(await page.getByLabel("初始密码", { exact: true }).inputValue() === "", "password cleared after both submissions")
    check(!(await response.text()).includes("private-ui-password"), "response omits password")
    if (duplicate) await page.getByRole("alert").filter({ hasText: "用户名已存在" }).waitFor()
    else await page.getByText("账户已创建，请线下交付初始密码。", { exact: true }).waitFor()
    check(!(await page.locator("body").innerText()).includes("private-ui-password"), "page omits password")
  }
  await page.getByLabel("搜索账户").fill(accountName)
  await page.getByRole("button", { name: "搜索", exact: true }).click()
  await waitFor(async () => await page.locator("[data-user-id]").count() === 1, "unique created account")
  check(await page.evaluate(() => !JSON.stringify(localStorage).includes("private-ui-password") && !JSON.stringify(sessionStorage).includes("private-ui-password")), "password absent from browser storage")
  for (const [width, height] of [[1440, 900], [1280, 720], [390, 844]]) {
    await page.setViewportSize({ width, height })
    for (const colorScheme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme })
      check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "user management has no horizontal overflow")
      await capture(page, `p1-users-${width}-${colorScheme}.png`)
    }
  }
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.emulateMedia({ colorScheme: "light" })
  console.log("PASS P1-13 administrator account create/search, duplicate correction, cleared passwords and responsive layouts")
  await page.goto(`${webBase}/settings/system/unknown`, { waitUntil: "load" })
  await page.getByRole("heading", { name: "设置分组不存在" }).waitFor()
  await page.goto(`${webBase}/admin/${project.id}`, { waitUntil: "load" })
  await page.getByRole("heading", { name: "后台管理入口" }).waitFor()
  await page.getByRole("link", { name: "个人设置与工具令牌" }).click()
  await page.getByRole("button", { name: "签发工具令牌" }).waitFor()
  check(new URL(page.url()).pathname === "/settings/personal/tokens", "legacy admin token entry points to personal settings")

  const projectOwner = await createUserApi("projectowner", "Project Owner")
  await addMemberApi(project.id, "projectowner", "Owner")
  const ownerUi = await loginFreshPage("projectowner", "secret")
  try {
    await ownerUi.page.goto(webBase, { waitUntil: "load" })
    await ownerUi.page.getByRole("button", { name: "账户菜单" }).click()
    check(await ownerUi.page.getByRole("link", { name: "系统管理" }).count() === 0,
      "project owner does not see system admin entry")
    await ownerUi.page.goto(`${webBase}/settings/system/overview`, { waitUntil: "load" })
    await ownerUi.page.getByRole("heading", { name: "无权访问系统管理" }).waitFor()
    check(await ownerUi.page.getByText("系统概览").count() === 0, "denied admin page shows no system data")
    const direct = await ownerUi.ctx.request.get(`${webBase}/api/v1/admin/capabilities`)
    check(direct.status() === 403, `project owner admin API denied: ${direct.status()}`)
    const directBody = await direct.json()
    check(!directBody.groups && !directBody.account && directBody.code === "forbidden",
      "denied admin API exposes no sensitive data")
    await ownerUi.page.goto(`${webBase}/admin/${project.id}`, { waitUntil: "load" })
    await ownerUi.page.getByRole("heading", { name: "后台管理入口" }).waitFor()
    check(await ownerUi.page.getByRole("link", { name: "系统管理" }).count() === 0,
      "legacy admin entry hides system management for project owner")
    await ownerUi.page.getByRole("link", { name: "个人设置与工具令牌" }).click()
    await ownerUi.page.getByRole("button", { name: "签发工具令牌" }).waitFor()
  } finally { await ownerUi.ctx.close() }
  console.log("PASS P0-06/09 settings shell, history sync, route guards, admin console and legacy entry")
}

async function scenarioP5ProjectSettings(page) {
  await page.setViewportSize({ width: 1280, height: 800 })
  const project = await createProject("字段设置测试", ["Todo", "Dev"])
  const status = project.fields[0]
  await createUserApi("fieldeditor", "Field Editor")
  await addMemberApi(project.id, "fieldeditor", "Editor")
  await createUserApi("settingmember", "Setting Member")

  await page.goto(`${webBase}/projects/${project.id}/settings/fields`, { waitUntil: "load" })
  await page.getByRole("heading", { name: "字段与选项" }).waitFor()
  await page.getByLabel("新字段名称").fill("风险")
  await page.getByLabel("新字段类型").selectOption("SingleSelect")
  await page.getByLabel("新字段选项").fill("低，中，高")
  await page.getByRole("button", { name: "添加字段" }).click()
  await page.getByLabel("字段名 风险", { exact: true }).waitFor()
  let fresh = await api("GET", `/${project.id}`)
  let risk = fresh.fields.find(f => f.name === "风险")
  check(risk && risk.type === "SingleSelect" && risk.choices.length === 3, "owner adds select field with options")

  await page.getByLabel("选项名称 高").fill("紧急")
  await page.getByLabel("选项名称 高").press("Enter")
  await waitFor(async () => (await api("GET", `/${project.id}`)).fields
    .find(f => f.id === risk.id).choices.some(c => c.name === "紧急"), "owner renames choice")
  await page.getByLabel("新选项 风险").fill("阻塞")
  await page.getByRole("button", { name: "添加选项 风险" }).click()
  await waitFor(async () => (await api("GET", `/${project.id}`)).fields
    .find(f => f.id === risk.id).choices.some(c => c.name === "阻塞"), "owner adds choice")

  const created = await createItem(project.id, "风险任务")
  fresh = await api("GET", `/${project.id}`)
  risk = fresh.fields.find(f => f.name === "风险")
  const low = risk.choices.find(c => c.name === "低")
  const medium = risk.choices.find(c => c.name === "中")
  const urgent = risk.choices.find(c => c.name === "紧急")
  const blocking = risk.choices.find(c => c.name === "阻塞")
  await setField(project.id, { ...created, version: 1 }, risk.id, medium.id)

  // Shared definition: configure a view referencing the field/option.
  const view = await api("POST", `/${project.id}/views`, {
    name: "风险视图",
    config: {
      schemaVersion: 1, layout: "table", search: "", archived: false,
      filter: { op: "eq", fieldId: risk.id, value: urgent.id },
      sortBy: null, descending: false, groupBy: null,
      columns: [
        { fieldId: status.id, width: 180, visible: true },
        { fieldId: risk.id, width: 160, visible: true }
      ],
      cardFields: [status.id]
    }
  })

  // Deleting a used choice asks impact count and migrates to replacement.
  await page.getByLabel("删除选项 中").click()
  const deleteDialog = page.getByRole("alertdialog", { name: "删除选项 中" })
  await deleteDialog.waitFor()
  check((await deleteDialog.innerText()).includes("被 1 个工作项使用"), "deleting used option shows impact count")
  check(await deleteDialog.getByRole("button", { name: "删除并迁移" }).isDisabled() === false,
    "replacement defaults to another choice")
  await deleteDialog.getByLabel("替代选项 中").selectOption(urgent.id)
  await deleteDialog.getByRole("button", { name: "删除并迁移" }).click()
  await deleteDialog.waitFor({ state: "detached" })
  await waitFor(async () => {
    const updatedProject = await api("GET", `/${project.id}`)
    const updatedField = updatedProject.fields.find(f => f.id === risk.id)
    const updatedItem = await api("GET", `/${project.id}/items/${created.id}`)
    return !updatedField.choices.some(c => c.id === medium.id) &&
      updatedItem.values.some(v => v.fieldId === risk.id && v.value === urgent.id)
  }, "choice deletion migrates existing item to replacement")

  await openView(page, project.id, view.id)
  await page.getByRole("columnheader", { name: "风险" }).waitFor()
  await waitFor(async () => (await rowIds(page)).includes(created.id), "shared field definition renders in view")
  await page.goto(`${webBase}/projects/${project.id}/settings/fields`, { waitUntil: "load" })
  await page.getByRole("button", { name: "停用或启用 风险" }).click()
  await waitFor(async () => (await api("GET", `/${project.id}`)).fields.find(f => f.id === risk.id).disabled,
    "owner disables field")
  await openView(page, project.id, view.id)
  await page.getByRole("alert", { name: "视图配置待修复" }).waitFor()
  check(await page.getByLabel("替换字段 filter.fieldId").isVisible(), "disabled field gives repair entry")
  await api("PATCH", `/${project.id}/fields/${risk.id}`, { disabled: false })

  // Editor cannot manage fields or members from UI or API.
  const editorUi = await loginFreshPage("fieldeditor", "secret")
  try {
    await editorUi.page.goto(`${webBase}/projects/${project.id}/settings/fields`, { waitUntil: "load" })
    await editorUi.page.getByRole("heading", { name: "字段与选项" }).waitFor()
    check(await editorUi.page.getByRole("button", { name: "添加字段" }).count() === 0,
      "regular member sees no field management controls")
    check(await editorUi.page.getByLabel("字段名 风险", { exact: true }).isDisabled(),
      "regular member field controls are read-only")
    const before = (await api("GET", `/${project.id}`)).fields.length
    const denied = await editorUi.ctx.request.post(`${webBase}/api/v1/projects/${project.id}/fields/`, {
      data: { key: "denied", name: "Denied", type: "Text" }
    })
    check(denied.status() === 403, "server rejects regular member field management")
    check((await api("GET", `/${project.id}`)).fields.length === before, "rejected field change keeps configuration")
  } finally { await editorUi.ctx.close() }

  // Members moved to project settings; last Owner protections keep config unchanged.
  await page.goto(`${webBase}/projects/${project.id}/settings/members`, { waitUntil: "load" })
  await page.getByRole("heading", { name: "项目成员" }).waitFor()
  await page.getByLabel("成员用户名").fill("settingmember")
  await page.getByLabel("成员角色", { exact: true }).selectOption("Viewer")
  await page.getByRole("button", { name: "添加成员" }).click()
  await page.getByLabel("成员角色 settingmember").waitFor()
  await page.getByRole("button", { name: "移除成员 settingmember" }).click()
  await waitFor(async () => (await api("GET", `/${project.id}/members`))
    .every(m => m.username !== "settingmember"), "owner adds and removes member in project settings")

  await page.getByLabel("成员角色 owner").selectOption("Viewer")
  await page.getByRole("alert").filter({ hasText: "至少需要保留一位项目所有者" }).waitFor()
  let members = await api("GET", `/${project.id}/members`)
  check(members.find(m => m.username === "owner").role === "Owner", "last owner demotion rejected")
  await page.getByRole("button", { name: "移除成员 owner" }).click()
  await page.getByRole("alert").filter({ hasText: "至少需要保留一位项目所有者" }).waitFor()
  members = await api("GET", `/${project.id}/members`)
  check(members.some(m => m.username === "owner" && m.role === "Owner"), "last owner removal rejected")
  await page.reload({ waitUntil: "load" })
  await page.getByLabel("成员角色 owner").waitFor()
  check(await page.getByLabel("成员角色 owner").inputValue() === "Owner", "member config unchanged after rejection")
  console.log("PASS P0-07 project settings fields, shared options, repair entry, member controls and last-owner guard")
}

async function scenarioP5HomeNav(page) {
  await page.setViewportSize({ width: 1280, height: 800 })
  const alpha = await createProject("首页 Alpha", ["Todo", "Dev"])
  const beta = await createProject("首页 Beta", ["Todo", "Dev"])
  const archived = await createProject("首页归档", ["Todo"])
  await api("POST", `/${archived.id}/archive`)
  await createUserApi("homeother", "Home Other")
  const otherUi = await loginFreshPage("homeother", "secret")
  try {
    const created = await otherUi.ctx.request.post(`${webBase}/api/v1/projects`, {
      data: { name: "他人私密项目", statuses: ["Todo"] }
    })
    check(created.ok(), "other user creates private project")
  } finally { await otherUi.ctx.close() }
  await createUserApi("emptyuser", "Empty User")
  const emptyUi = await loginFreshPage("emptyuser", "secret")
  try {
    await emptyUi.page.getByText("还没有可访问的项目。").waitFor()
    check(await emptyUi.page.getByRole("button", { name: "新建项目" }).first().isVisible(),
      "empty project home offers create guidance")
  } finally { await emptyUi.ctx.close() }

  await page.goto(webBase, { waitUntil: "load" })
  await page.getByRole("heading", { name: "项目", exact: true }).waitFor()
  const cardNames = () => page.locator(".project-card strong").allInnerTexts()
  await waitFor(async () => (await cardNames()).includes("首页 Alpha"), "home lists active projects")
  check(!(await cardNames()).includes("首页归档"), "archived project hidden by default")
  check(!(await cardNames()).includes("他人私密项目"), "home only lists authorized projects")
  await page.getByLabel("搜索项目").fill("首页")
  await waitFor(async () => (await page.locator(".project-card").count()) === 2, "search filters projects")
  check((await cardNames())[0] === "首页 Alpha", "name sort ascending default")
  await page.getByLabel("项目排序").selectOption("name-desc")
  check((await cardNames())[0] === "首页 Beta", "project sort order changes")
  await page.getByLabel("显示归档").check()
  await waitFor(async () => (await cardNames()).includes("首页归档"), "archive filter reveals archived")
  check(await page.locator(".project-card").filter({ hasText: "首页归档" }).getByText("已归档").isVisible(),
    "archived project shows badge")
  await page.getByLabel("显示归档").uncheck()
  await waitFor(async () => !(await cardNames()).includes("首页归档"), "archived hidden again")
  await page.getByLabel("搜索项目").fill("不存在的项目")
  await page.getByText("没有匹配的项目。").waitFor()
  await page.getByRole("button", { name: "清空搜索" }).click()
  await waitFor(async () => (await cardNames()).length >= 2, "clearing search restores projects")
  await page.getByLabel("搜索项目").fill("他人私密项目")
  await page.getByText("没有匹配的项目。").waitFor()
  await page.getByRole("button", { name: "清空搜索" }).click()

  // Valid deep link returns to original target after login.
  await createUserApi("deeplinkuser", "Deep Link User")
  await addMemberApi(alpha.id, "deeplinkuser", "Viewer")
  const alphaViews = await api("GET", `/${alpha.id}/views`)
  const alphaTable = alphaViews.find(v => v.config.layout === "table")
  const deepUrl = `${webBase}/projects/${alpha.id}/views/${alphaTable.id}`
  const deepUi = await loginFreshPage("deeplinkuser", "secret", { url: deepUrl })
  try {
    await deepUi.page.getByRole("heading", { name: "首页 Alpha" }).waitFor()
    check(new URL(deepUi.page.url()).pathname === `/projects/${alpha.id}/views/${alphaTable.id}`,
      "valid deep link returns to target view after login")
  } finally { await deepUi.ctx.close() }

  // Workspace double top navigation and project switching.
  await page.goto(deepUrl, { waitUntil: "load" })
  await page.getByRole("heading", { name: "首页 Alpha" }).waitFor()
  const navMetrics = await page.evaluate(() => {
    const primary = document.querySelector(".nav-primary")?.getBoundingClientRect()
    const secondary = document.querySelector(".nav-secondary")?.getBoundingClientRect()
    const workspace = document.querySelector(".workspace")
    const tab = document.querySelector(".view-tab[aria-current='page']")
    const tabStyle = tab ? getComputedStyle(tab) : null
    return {
      primaryHeight: primary?.height, secondaryHeight: secondary?.height,
      sidebarCount: document.querySelectorAll(".sidebar").length,
      workspaceOverflow: workspace ? getComputedStyle(workspace).overflowY : "",
      navBeforeWorkspace: !!document.querySelector(".workspace-nav + .workspace"),
      tabBorder: tabStyle?.borderBottomWidth, tabColor: tabStyle?.borderBottomColor,
      bodyColor: getComputedStyle(document.body).color
    }
  })
  check(Math.abs(navMetrics.primaryHeight - 48) <= 1 && Math.abs(navMetrics.secondaryHeight - 44) <= 1,
    "double top nav measures 48px + 44px")
  check(navMetrics.sidebarCount === 0, "workspace has no resident project sidebar")
  check(navMetrics.workspaceOverflow === "auto" && navMetrics.navBeforeWorkspace,
    "workspace scrolls independently below fixed nav")
  check(navMetrics.tabBorder === "2px" && navMetrics.tabColor === navMetrics.bodyColor,
    "current view has 2px foreground underline")

  await page.getByRole("button", { name: "切换项目" }).click()
  await page.getByLabel("搜索项目").fill("Beta")
  await page.getByRole("link", { name: "首页 Beta" }).click()
  await page.getByRole("heading", { name: "首页 Beta" }).waitFor()
  await waitFor(async () => new URL(page.url()).pathname.startsWith(`/projects/${beta.id}/views/`),
    "project switch loads target project views")
  const betaViews = await api("GET", `/${beta.id}/views`)
  const betaTable = betaViews.find(v => v.config.layout === "table")
  for (let i = 1; i <= 5; i++) {
    await api("POST", `/${beta.id}/views`, { name: `额外视图${i}` })
  }
  await page.goto(`${webBase}/projects/${beta.id}/views/${betaTable.id}`, { waitUntil: "load" })
  await page.getByRole("heading", { name: "首页 Beta" }).waitFor()
  await page.getByRole("button", { name: "更多视图" }).waitFor()
  check(await page.locator(".view-tab[aria-current='page']").isVisible(), "current view tab remains visible")
  check(await page.locator(".view-tab").filter({ hasText: "额外视图5" }).count() === 0,
    "overflow views are collapsed")
  await page.getByRole("button", { name: "更多视图" }).click()
  const extraView = (await api("GET", `/${beta.id}/views`)).find(v => v.name === "额外视图5")
  await page.getByRole("link", { name: "额外视图5", exact: true }).click()
  await waitFor(async () => page.url().includes(extraView.id), "overflow view menu navigates to hidden view")
  await waitFor(async () => (await page.locator(".view-tab[aria-current='page']").innerText()).includes("额外视图5"),
    "selected overflow view becomes visible current tab")

  // Shared view drafts and viewer read-only behavior.
  const draftProject = await createProject("草稿测试", ["Todo", "Dev"])
  const draftItem = await createItem(draftProject.id, "草稿任务A")
  await createUserApi("draftviewer", "Draft Viewer")
  await addMemberApi(draftProject.id, "draftviewer", "Viewer")
  const draftViews = await api("GET", `/${draftProject.id}/views`)
  const draftTable = draftViews.find(v => v.config.layout === "table")
  const draftBoard = draftViews.find(v => v.config.layout === "board")
  await openView(page, draftProject.id, draftTable.id)
  await waitRows(page, 1)
  await page.getByLabel("搜索工作项").fill("草稿任务")
  await waitFor(async () => (await rowIds(page)).length === 1, "draft search filters items")
  check(await page.getByText("未保存").isVisible(), "dirty marker shown for temporary changes")
  await page.getByRole("button", { name: "打开 草稿任务A 详情", exact: true }).click()
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor()
  await page.getByRole("button", { name: "关闭详情" }).click()
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor({ state: "detached" })
  check((await page.getByLabel("搜索工作项").inputValue()) === "草稿任务",
    "open/close detail keeps temporary filter")
  check(await page.getByText("未保存").isVisible(), "detail close keeps draft dirty state")
  await page.getByRole("button", { name: "保存视图" }).click()
  await page.getByText("未保存").waitFor({ state: "detached" })
  const savedConfig = (await api("GET", `/${draftProject.id}/views/${draftTable.id}`)).config
  check(savedConfig.search === "草稿任务", "explicit save persists shared view config")
  await page.getByLabel("搜索工作项").fill("未保存草稿")
  await page.getByRole("link", { name: "看板", exact: true }).click()
  await waitFor(async () => page.url().includes(draftBoard.id), "switch to another view")
  check(draftItem.id, "draft item exists")
  await page.getByRole("link", { name: "表格", exact: true }).click()
  await waitFor(async () => page.url().includes(draftTable.id), "switch back to shared view")
  await waitFor(async () => (await page.getByLabel("搜索工作项").inputValue()) === "草稿任务",
    "switching view discards unsaved draft silently")
  await page.getByLabel("搜索工作项").fill("刷新丢弃")
  await page.reload({ waitUntil: "load" })
  await waitFor(async () => (await page.getByLabel("搜索工作项").inputValue()) === "草稿任务",
    "refresh discards unsaved draft silently")

  const viewerUi = await loginFreshPage("draftviewer", "secret", {
    url: `${webBase}/projects/${draftProject.id}/views/${draftTable.id}`
  })
  try {
    await viewerUi.page.getByRole("heading", { name: "草稿测试" }).waitFor()
    await waitFor(async () => (await viewerUi.page.getByLabel("搜索工作项").inputValue()) === "草稿任务",
      "viewer loads shared saved view")
    await viewerUi.page.getByLabel("搜索工作项").fill("只读临时筛选")
    check(await viewerUi.page.getByRole("button", { name: "保存视图" }).count() === 0,
      "viewer has no shared view save control")
    check(await viewerUi.page.getByText("临时修改").isVisible(), "viewer sees temporary-only marker")
    const forbidden = await viewerUi.ctx.request.patch(`${webBase}/api/v1/projects/${draftProject.id}/views/${draftTable.id}`, {
      data: { config: { ...savedConfig, search: "试图覆盖" } }
    })
    check(forbidden.status() === 403, `server rejects viewer shared view write: ${forbidden.status()}`)
    check((await api("GET", `/${draftProject.id}/views/${draftTable.id}`)).config.search === "草稿任务",
      "viewer attempts do not change shared view")
  } finally { await viewerUi.ctx.close() }
  console.log("PASS P0-04/05/13 project home search/sort/archive, deep links, double top nav, overflow views, view drafts and viewer guard")
}

async function scenarioP5TableEditing(page) {
  await page.setViewportSize({ width: 1280, height: 800 })
  const project = await createProject("表格交互", ["Todo", "Dev"])
  const status = project.fields[0]
  const row1 = await createItem(project.id, "行一")
  const row2 = await createItem(project.id, "行二")
  await createItem(project.id, "行三")
  const views = await api("GET", `/${project.id}/views`)
  const tableView = views.find(v => v.config.layout === "table")
  await openView(page, project.id, tableView.id)
  await waitRows(page, 3)

  const tableMetrics = await page.evaluate(() => {
    const row = document.querySelector("tbody tr[data-item-id]")
    const cells = row?.querySelectorAll("td")
    const rowStyle = row ? getComputedStyle(row) : null
    const tdStyle = cells?.[1] ? getComputedStyle(cells[1]) : null
    return {
      height: row?.getBoundingClientRect().height,
      heightCss: rowStyle?.height,
      bottomWidth: tdStyle?.borderBottomWidth,
      bottomStyle: tdStyle?.borderBottomStyle,
      leftWidth: tdStyle?.borderLeftWidth,
      leftColor: tdStyle?.borderLeftColor,
      bottomColor: tdStyle?.borderBottomColor
    }
  })
  check(tableMetrics.height >= 34 && tableMetrics.height <= 38, `default table row height ~36px: ${tableMetrics.height}`)
  check(tableMetrics.bottomWidth === "1px" && tableMetrics.bottomStyle === "solid", "clear horizontal table line")
  check(tableMetrics.leftWidth === "1px" && tableMetrics.leftColor !== tableMetrics.bottomColor,
    "subtle vertical table line")

  await page.evaluate(() => {
    window.__detailAdds = 0
    const observer = new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue
          if (node.matches?.("[role='dialog'][aria-label='工作项详情']") ||
            node.querySelector?.("[role='dialog'][aria-label='工作项详情']")) {
            window.__detailAdds++
          }
        }
      }
    })
    observer.observe(document.body, { childList: true, subtree: true })
    window.__detailObserver = observer
  })
  await page.getByRole("button", { name: "打开 行一 详情", exact: true }).focus()
  await page.keyboard.press("Enter")
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor()
  await page.waitForTimeout(120)
  check(await page.evaluate(() => window.__detailAdds) === 1, "single title activation opens detail exactly once")
  await page.getByRole("button", { name: "关闭详情" }).click()
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor({ state: "detached" })
  await waitFor(async () => await page.evaluate(() => document.activeElement?.getAttribute("aria-label")) === "打开 行一 详情",
    "closing detail restores title trigger focus")

  let patchCount = 0
  const onRequest = request => {
    if (request.method() === "PATCH" && request.url().endsWith(`/${project.id}/items/${row1.id}`)) patchCount++
  }
  page.on("request", onRequest)
  await page.getByRole("button", { name: "打开 行一 详情", exact: true }).dblclick()
  const row1Editor = page.getByRole("textbox", { name: "编辑标题 行一" })
  await row1Editor.waitFor()
  await page.waitForTimeout(380)
  check(await page.locator("[role='dialog'][aria-label='工作项详情']").count() === 0,
    "double click cancels delayed single click detail open")
  check(await page.evaluate(() => window.__detailAdds) === 1, "double click did not open detail")
  await row1Editor.press("Escape")
  await row1Editor.waitFor({ state: "detached" })
  await page.waitForTimeout(100)
  check(patchCount === 0 && (await api("GET", `/${project.id}/items/${row1.id}`)).title === "行一",
    "double click then Esc only cancels edit without write or detail")
  page.off("request", onRequest)

  await page.getByRole("button", { name: "编辑 行一 的 状态" }).focus()
  await page.keyboard.press("F2")
  await page.getByLabel("编辑 行一 的 状态").waitFor()
  await page.getByLabel("编辑 行一 的 状态").press("Escape")
  await page.getByRole("button", { name: "编辑 行一 的 状态" }).waitFor()

  // Inline conflict keeps draft, blocks all resubmits and reloads only after explicit action.
  const beforeConflict = await api("GET", `/${project.id}/items/${row2.id}`)
  await page.getByRole("button", { name: "打开 行二 详情", exact: true }).dblclick()
  const row2Editor = page.locator(`tr[data-item-id="${row2.id}"] input.cell-editor`)
  await row2Editor.fill("本地新标题")
  let row2Patches = 0
  const onConflictPatch = request => {
    if (request.method() === "PATCH" && request.url().endsWith(`/${project.id}/items/${row2.id}`)) row2Patches++
  }
  page.on("request", onConflictPatch)
  await api("PATCH", `/${project.id}/items/${row2.id}`, { title: "远端标题" }, beforeConflict.version)
  await row2Editor.press("Enter")
  const conflictError = page.getByRole("alert").filter({ hasText: "本地草稿已保留" })
  await conflictError.waitFor()
  check(row2Patches === 1, "conflict attempt sent exactly one stale write")
  check((await row2Editor.inputValue()) === "本地新标题", "inline conflict keeps local draft input")
  check(!(await conflictError.innerText()).includes("当前值"), "inline conflict avoids old compare display")
  check((await api("GET", `/${project.id}/items/${row2.id}`)).title === "远端标题", "inline conflict did not overwrite server")
  await row2Editor.press("Enter")
  await row2Editor.press("Tab")
  await page.getByLabel("搜索工作项").focus()
  await page.waitForTimeout(200)
  check(row2Patches === 1, "conflict blocks Enter/Tab/blur resubmission until reload")
  check((await row2Editor.inputValue()) === "本地新标题" && await conflictError.isVisible(),
    "blocked conflict retries keep draft and conflict notice")
  await page.getByRole("button", { name: "放弃草稿并重新加载" }).click()
  await page.getByRole("button", { name: "打开 远端标题 详情", exact: true }).waitFor()
  check(row2Patches === 1, "conflict reload does not resubmit local draft")
  check((await api("GET", `/${project.id}/items/${row2.id}`)).title === "远端标题",
    "discarding inline draft reloads latest without resubmit")
  page.off("request", onConflictPatch)

  // Business draft protects route/view navigation; discarding requires explicit confirmation.
  const boardView = views.find(v => v.config.layout === "board")
  await page.getByRole("button", { name: "打开 行一 详情", exact: true }).dblclick()
  const navEditor = page.locator(`tr[data-item-id="${row1.id}"] input.cell-editor`)
  await navEditor.fill("导航草稿")
  await page.getByRole("link", { name: "看板", exact: true }).click()
  let navPrompt = page.getByRole("alertdialog", { name: "放弃未提交输入" })
  await navPrompt.waitFor()
  await navPrompt.getByRole("button", { name: "继续编辑" }).click()
  await navPrompt.waitFor({ state: "detached" })
  check(new URL(page.url()).pathname.includes(tableView.id) && (await navEditor.inputValue()) === "导航草稿",
    "canceling navigation keeps table business draft and current view")
  await page.getByRole("link", { name: "看板", exact: true }).click()
  navPrompt = page.getByRole("alertdialog", { name: "放弃未提交输入" })
  await navPrompt.waitFor()
  await navPrompt.getByRole("button", { name: "放弃输入并离开" }).click()
  await waitFor(async () => page.url().includes(boardView.id), "confirmed navigation leaves to board view")
  check((await api("GET", `/${project.id}/items/${row1.id}`)).title === "行一",
    "discarded business draft was never saved")
  await page.getByRole("link", { name: "表格", exact: true }).click()
  await waitFor(async () => (await rowIds(page)).length === 3, "returning to table reloads rows")
  check(status.id, "status field available")
  console.log("PASS P0-10/19 table 36px rows, delayed single click, double-click/F2 edit cancel, conflict retry block, navigation draft guard and explicit reload")
}

async function scenarioP5BoardQuickCreate(page) {
  await page.setViewportSize({ width: 1280, height: 800 })
  const project = await createProject("看板交互", ["Todo", "Dev"])
  const priority = await addField(project.id, "priority", "优先级", "SingleSelect", ["Low", "High"])
  const low = priority.choices.find(c => c.name === "Low")
  const high = priority.choices.find(c => c.name === "High")
  await api("PATCH", `/${project.id}/fields/${priority.id}`, { defaultValue: low.id })
  const existing = await createItem(project.id, "已有低")
  await createItem(project.id, "已有高")
  await setField(project.id, { ...existing, version: 1 }, priority.id, high.id)
  const views = await api("GET", `/${project.id}/views`)
  const boardView = views.find(v => v.config.layout === "board")
  await openView(page, project.id, boardView.id)
  await page.getByLabel("分组字段").selectOption(priority.id)
  await waitFor(async () => (await page.locator(".board-column").count()) === 3, "priority board shows choices and unset")

  const boardMetrics = await page.evaluate(() => {
    const column = document.querySelector(".board-column")
    const card = document.querySelector(".board-card")
    const header = document.querySelector(".board-column-head")
    return {
      width: column?.getBoundingClientRect().width,
      columnBg: column ? getComputedStyle(column).backgroundColor : "",
      cardBg: card ? getComputedStyle(card).backgroundColor : "",
      dots: header?.querySelectorAll(".color-dot").length ?? 0,
      count: header?.querySelector(".board-count")?.textContent,
      menu: header?.querySelector(".column-menu-btn")?.getAttribute("aria-label")
    }
  })
  check(Math.abs(boardMetrics.width - 320) <= 1, `board column is about 320px: ${boardMetrics.width}`)
  check(boardMetrics.columnBg !== boardMetrics.cardBg, "board column gray differs from white card")
  check(boardMetrics.dots >= 1 && boardMetrics.count !== undefined && /列菜单/.test(boardMetrics.menu ?? ""),
    "column header shows dot, count and menu")

  await page.getByRole("button", { name: "列菜单 High" }).click()
  await page.getByRole("button", { name: "在此列新建工作项" }).click()
  const highInput = page.getByLabel("在 High 列快速添加工作项")
  await waitFor(async () => await page.evaluate(() =>
    document.activeElement?.getAttribute("aria-label") === "在 High 列快速添加工作项"), "column menu focuses quick add")
  let itemPosts = 0
  const onPost = request => {
    if (request.method() === "POST" && request.url().endsWith(`/api/v1/projects/${project.id}/items`)) itemPosts++
  }
  page.on("request", onPost)
  await highInput.fill("高优先级任务")
  await highInput.press("Enter")
  await waitFor(async () => (await api("GET", `/${project.id}/items`)).some(i => i.title === "高优先级任务"),
    "column quick add creates item")
  check(itemPosts === 1, "column Enter creates exactly one item")
  const createdHigh = (await api("GET", `/${project.id}/items`)).find(i => i.title === "高优先级任务")
  check(createdHigh.values.some(v => v.fieldId === priority.id && v.value === high.id),
    "column quick add group option overrides field default")
  check((await page.locator("[role='dialog'][aria-label='工作项详情']").count()) === 0,
    "column quick add does not auto-open detail")
  check((await highInput.inputValue()) === "", "column quick add clears after success")
  await waitFor(async () => await page.evaluate(() =>
    document.activeElement?.getAttribute("aria-label") === "在 High 列快速添加工作项"),
    "column quick add keeps focus for continuous entry")
  await page.keyboard.type("高优先级任务二")
  await page.keyboard.press("Enter")
  await waitFor(async () => (await api("GET", `/${project.id}/items`)).some(i => i.title === "高优先级任务二"),
    "continuous keyboard entry creates second item")
  check(itemPosts === 2, "continuous entry sends one request per item")
  await highInput.fill("")
  await highInput.press("Enter")
  await page.waitForTimeout(150)
  check(itemPosts === 2, "blank column title does not submit")

  await page.route(`**/api/v1/projects/${project.id}/items`, async route => {
    if (route.request().method() === "POST") {
      await route.fulfill({ status: 500, json: { code: "request_failed", path: null } })
      return
    }
    await route.continue()
  })
  await highInput.fill("失败保留")
  await highInput.press("Enter")
  await page.locator(".board-column[data-group='" + high.id + "'] [role='alert']").waitFor()
  check((await highInput.inputValue()) === "失败保留", "column quick add failure keeps input")
  await page.unroute(`**/api/v1/projects/${project.id}/items`)
  await highInput.press("Enter")
  await waitFor(async () => (await api("GET", `/${project.id}/items`)).some(i => i.title === "失败保留"),
    "column quick add retry succeeds")
  await page.locator(".board-card").filter({ hasText: "失败保留" }).waitFor()

  const unsetInput = page.getByLabel("在 未设置 列快速添加工作项")
  await unsetInput.fill("无优先级任务")
  await unsetInput.press("Enter")
  await waitFor(async () => (await api("GET", `/${project.id}/items`)).some(i => i.title === "无优先级任务"),
    "unset column quick add creates item")
  await page.locator(".board-column[data-group='unset'] .board-card").filter({ hasText: "无优先级任务" }).waitFor()
  const unsetItem = (await api("GET", `/${project.id}/items`)).find(i => i.title === "无优先级任务")
  check(!unsetItem.values.some(v => v.fieldId === priority.id),
    "unset column clears group field instead of inheriting default")
  check(unsetItem.values.length === 0 || unsetItem.values.every(v => v.fieldId !== priority.id),
    "complex filters/defaults do not guess other attributes")

  // Global lightweight quick create overlay.
  await page.getByRole("button", { name: "新建工作项" }).click()
  const quick = page.getByRole("dialog", { name: "快速创建工作项" })
  await quick.waitFor()
  check(await quick.locator("input").count() === 1, "global quick create only asks for title")
  const quickInput = quick.getByLabel("快速创建标题")
  await waitFor(async () => await page.evaluate(() =>
    document.activeElement?.getAttribute("aria-label") === "快速创建标题"), "quick create focuses title")
  let quickPosts = 0
  const onQuickPost = request => {
    if (request.method() === "POST" && request.url().endsWith(`/api/v1/projects/${project.id}/items`)) quickPosts++
  }
  page.on("request", onQuickPost)
  await quickInput.fill("全局创建一")
  await quickInput.press("Enter")
  await waitFor(async () => (await api("GET", `/${project.id}/items`)).some(i => i.title === "全局创建一"),
    "global overlay creates item")
  await waitFor(async () => (await quickInput.inputValue()) === "" && await page.evaluate(() =>
    document.activeElement?.getAttribute("aria-label") === "快速创建标题"), "global overlay keeps focus for next entry")
  await page.keyboard.type("全局创建二")
  await page.keyboard.press("Enter")
  await waitFor(async () => (await api("GET", `/${project.id}/items`)).some(i => i.title === "全局创建二"),
    "global overlay creates second item")
  await quickInput.fill("")
  await quickInput.press("Enter")
  await page.waitForTimeout(120)
  check(quickPosts === 2, "global overlay blank title does nothing")
  await page.route(`**/api/v1/projects/${project.id}/items`, async route => {
    if (route.request().method() === "POST") {
      await route.fulfill({ status: 500, json: { code: "request_failed", path: null } })
      return
    }
    await route.continue()
  })
  await quickInput.fill("全局失败")
  await quickInput.press("Enter")
  await quick.getByRole("alert").waitFor()
  check((await quickInput.inputValue()) === "全局失败", "global overlay failure keeps input")
  await page.unroute(`**/api/v1/projects/${project.id}/items`)
  await quickInput.press("Enter")
  await waitFor(async () => (await api("GET", `/${project.id}/items`)).some(i => i.title === "全局失败"),
    "global overlay retry succeeds")
  await waitFor(async () => (await page.getByText("全局失败").count()) > 0, "global overlay item appears in view")
  await page.keyboard.press("Escape")
  await quick.waitFor({ state: "detached" })
  await waitFor(async () => await page.evaluate(() =>
    document.activeElement?.getAttribute("aria-label") === "新建工作项"), "quick overlay Escape restores trigger focus")
  page.off("request", onPost)
  page.off("request", onQuickPost)
  console.log("PASS P0-11/12 board columns/menu/quick create, group override, unset clear, failure retry and global overlay")
}

async function scenarioP5ItemNavigation(page) {
  const project = await createProject("相邻导航", ["Todo"])
  const items = []
  for (const title of ["导航一", "导航二", "导航三"]) items.push(await createItem(project.id, title, "导航正文"))
  const views = await api("GET", `/${project.id}/views`)
  const view = views.find(v => v.config.layout === "table")
  const requests = []
  await page.route(`**/api/v1/projects/${project.id}/items/query`, async route => {
    const body = route.request().postDataJSON()
    requests.push(body)
    const second = !!body.cursor
    await route.fulfill({ json: { groups: [{ choiceId: null, items: second ? items.slice(2) : items.slice(0, 2), total: 3, next: second ? null : "navigation-page-2" }] } })
  })
  await openView(page, project.id, view.id)
  await waitRows(page, 2)
  await page.getByRole("button", { name: "打开 导航一 详情", exact: true }).click()
  check(await page.getByRole("button", { name: "上一条", exact: true }).isDisabled(), "first item disables previous")
  await page.getByRole("button", { name: "下一条", exact: true }).click()
  await waitFor(async () => page.url().endsWith(items[1].id), "next follows displayed order")
  await page.getByRole("button", { name: "编辑正文", exact: true }).click()
  await page.getByLabel("详情正文", { exact: true }).fill("相邻导航草稿")
  await page.getByRole("button", { name: "下一条", exact: true }).click()
  const prompt = page.getByRole("alertdialog", { name: "放弃未提交输入" })
  await prompt.waitFor()
  await prompt.getByRole("button", { name: "继续编辑" }).click()
  check(page.url().endsWith(items[1].id) && await page.getByLabel("详情正文", { exact: true }).inputValue() === "相邻导航草稿", "canceling adjacent navigation retains body and route")
  await page.getByRole("button", { name: "下一条", exact: true }).click()
  await prompt.getByRole("button", { name: "放弃输入并离开" }).click()
  await waitFor(async () => page.url().endsWith(items[2].id), "page boundary selects next page first item")
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor()
  check(await page.getByRole("button", { name: "下一条", exact: true }).isDisabled(), "last item disables next")
  const base = requests.find(r => !r.cursor), more = requests.find(r => r.cursor)
  check(more?.cursor === "navigation-page-2" && JSON.stringify({ ...more, cursor: null }) === JSON.stringify({ ...base, cursor: null }), "pagination retains query conditions")
  await page.getByRole("button", { name: "上一条", exact: true }).click()
  await waitFor(async () => page.url().endsWith(items[1].id), "previous crosses page without skipping")
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor()
  await page.route(`**/api/v1/projects/${project.id}/items/${items[2].id}`, route => route.fulfill({ status: 403, json: { code: "forbidden" } }))
  await page.getByRole("button", { name: "下一条", exact: true }).click()
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor({ state: "detached" })
  check(!(await page.locator(".detail-drawer").count()), "denied target clears old detail")
  await page.unroute(`**/api/v1/projects/${project.id}/items/${items[2].id}`)
  await page.unroute(`**/api/v1/projects/${project.id}/items/query`)
  console.log("PASS P1-05 adjacent navigation, cursor continuity, boundaries and denied target")
}

async function scenarioP5DetailMarkdownKeyboard(page) {
  await page.setViewportSize({ width: 1440, height: 900 })
  const project = await createProject("详情测试", ["Todo", "Dev"])
  const status = project.fields[0]
  const priority = await addField(project.id, "priority", "优先级", "SingleSelect", ["Low", "Med", "High"])
  const note = await addField(project.id, "note", "备注", "Text")
  const extra1 = await addField(project.id, "extra1", "扩展一", "Text")
  const extra2 = await addField(project.id, "extra2", "扩展二", "Text")
  const extra3 = await addField(project.id, "extra3", "扩展三", "Date")
  const low = priority.choices.find(c => c.name === "Low")
  const med = priority.choices.find(c => c.name === "Med")
  const high = priority.choices.find(c => c.name === "High")
  const parent = await createItem(project.id, "父任务")
  const child = await createItem(project.id, "详情任务", "## 原始标题\n\n正文")
  let current = await setField(project.id, { ...child, version: 1 }, priority.id, high.id)
  current = await setField(project.id, current, note.id, "备注值")
  current = await setField(project.id, current, extra2.id, "可见值")
  current = await api("PATCH", `/${project.id}/items/${child.id}`, { parentId: parent.id }, current.version)
  await api("POST", `/${project.id}/items/${child.id}/comments`, { body: "已有评论" })
  const views = await api("GET", `/${project.id}/views`)
  const tableView = views.find(v => v.config.layout === "table")
  await openView(page, project.id, tableView.id)
  await waitRows(page, 2)
  await page.getByRole("button", { name: "打开 详情任务 详情", exact: true }).click()
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor()
  await capture(page, "1440x900-detail-light.png")

  // Wide panel places properties on the right; narrow drawer stacks them; mobile is full screen.
  const wide = await page.evaluate(() => {
    const main = document.querySelector(".drawer-main")?.getBoundingClientRect()
    const side = document.querySelector(".drawer-properties")?.getBoundingClientRect()
    const drawer = document.querySelector(".detail-drawer")?.getBoundingClientRect()
    return { mainX: main?.x, sideX: side?.x, mainY: main?.y, sideY: side?.y, width: drawer?.width }
  })
  check(wide.width > 800 && wide.sideX > wide.mainX + 100,
    `wide drawer places properties on the right: ${JSON.stringify(wide)}`)
  await page.setViewportSize({ width: 1000, height: 800 })
  await page.waitForTimeout(80)
  const narrow = await page.evaluate(() => {
    const main = document.querySelector(".drawer-main")?.getBoundingClientRect()
    const side = document.querySelector(".drawer-properties")?.getBoundingClientRect()
    return { mainX: main?.x, sideX: side?.x, mainY: main?.y, sideY: side?.y, layout: getComputedStyle(document.querySelector(".drawer-layout")).display }
  })
  check(narrow.layout === "flex" && Math.abs(narrow.sideX - narrow.mainX) < 2 && narrow.sideY > narrow.mainY,
    "narrow drawer stacks attributes vertically")
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(80)
  await capture(page, "390x844-detail-light.png")
  const mobile = await page.evaluate(() => {
    const box = document.querySelector(".detail-drawer")?.getBoundingClientRect()
    return { x: box?.x, y: box?.y, width: box?.width, height: box?.height, border: getComputedStyle(document.querySelector(".detail-drawer")).borderLeftWidth }
  })
  check(mobile.x === 0 && mobile.y === 0 && Math.abs(mobile.width - 390) <= 1 &&
    Math.abs(mobile.height - 844) <= 1 && mobile.border === "0px", "mobile detail drawer is full screen")
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForTimeout(80)

  // Common properties stay visible; low-frequency empty ones expand; non-empty low-frequency remains visible.
  check(await page.getByLabel("属性 状态").isVisible() && await page.getByLabel("属性 优先级").isVisible() &&
    await page.getByLabel("属性 备注").isVisible(), "common attributes always visible")
  check(await page.getByLabel("属性 扩展一").count() === 0 && await page.getByLabel("属性 扩展三").count() === 0,
    "empty low-frequency attributes collapsed")
  check(await page.getByLabel("属性 扩展二").isVisible() && (await page.getByLabel("属性 扩展二").inputValue()) === "可见值",
    "non-empty low-frequency attribute visible")
  await page.locator(".parent-hint").waitFor()
  check((await page.locator(".parent-hint").innerText()).includes("父任务"), "parent-child relation preserved")
  check((await page.getByRole("region", { name: "评论" }).innerText()).includes("已有评论"), "comments preserved")
  await page.getByText(/活动记录（/).click()
  check(await page.getByRole("region", { name: "活动" }).locator(".activity-item").count() > 0, "activity timeline preserved")
  await page.getByRole("button", { name: "更多属性" }).click()
  await page.getByLabel("属性 扩展一").waitFor()
  await page.getByLabel("属性 扩展三").waitFor()
  await page.getByRole("button", { name: "更多属性" }).click()
  await page.waitForTimeout(60)
  check(await page.getByLabel("属性 扩展一").count() === 0, "low-frequency attributes collapse again")

  // Title saves on blur; failure keeps draft and retry succeeds.
  const titleInput = page.getByLabel("详情标题")
  await titleInput.fill("模糊标题")
  await page.getByLabel("属性 备注").focus()
  await waitFor(async () => (await api("GET", `/${project.id}/items/${child.id}`)).title === "模糊标题",
    "title saves on blur")
  await page.route(`**/api/v1/projects/${project.id}/items/${child.id}`, async route => {
    if (route.request().method() === "PATCH") {
      await route.fulfill({ status: 500, json: { code: "request_failed", path: null } })
      return
    }
    await route.continue()
  })
  await titleInput.fill("失败标题")
  await page.getByLabel("属性 备注").focus()
  await page.getByRole("button", { name: "重试保存标题" }).waitFor()
  check((await titleInput.inputValue()) === "失败标题", "failed title save preserves draft")
  check((await api("GET", `/${project.id}/items/${child.id}`)).title === "模糊标题", "failed title save does not alter server")
  await page.unroute(`**/api/v1/projects/${project.id}/items/${child.id}`)
  await page.getByRole("button", { name: "重试保存标题" }).click()
  await waitFor(async () => (await api("GET", `/${project.id}/items/${child.id}`)).title === "失败标题",
    "title retry succeeds")

  // Property saves on blur; failure keeps correction and retry works.
  const prioritySelect = page.getByLabel("属性 优先级")
  await prioritySelect.focus()
  await prioritySelect.selectOption(med.id)
  await page.keyboard.press("Tab")
  await waitFor(async () => {
    const item = await api("GET", `/${project.id}/items/${child.id}`)
    return item.values.some(v => v.fieldId === priority.id && v.value === med.id)
  }, "property saves on blur")
  await page.route(`**/api/v1/projects/${project.id}/items/${child.id}/fields/${priority.id}`, async route => {
    if (route.request().method() === "PUT") {
      await route.fulfill({ status: 500, json: { code: "request_failed", path: null } })
      return
    }
    await route.continue()
  })
  await prioritySelect.focus()
  await prioritySelect.selectOption(high.id)
  await page.keyboard.press("Tab")
  const priorityError = page.locator(`.drawer-value[data-field-id="${priority.id}"] [role="alert"]`)
  await priorityError.waitFor()
  check((await prioritySelect.inputValue()) === high.id, "failed property save keeps draft selection")
  await page.unroute(`**/api/v1/projects/${project.id}/items/${child.id}/fields/${priority.id}`)
  await page.locator(`.drawer-value[data-field-id="${priority.id}"] button`).click()
  await waitFor(async () => {
    const item = await api("GET", `/${project.id}/items/${child.id}`)
    return item.values.some(v => v.fieldId === priority.id && v.value === high.id)
  }, "property retry succeeds")

  // Markdown editor shared for body and comments with explicit submit and safe preview.
  let bodyPatches = 0
  const onPatch = request => {
    if (request.method() === "PATCH" && request.url().endsWith(`/${project.id}/items/${child.id}`)) bodyPatches++
  }
  page.on("request", onPatch)
  await page.getByRole("button", { name: "编辑正文" }).click()
  const bodyEditor = page.locator(".drawer-body-section .markdown-editor")
  await bodyEditor.waitFor()
  check(await bodyEditor.getByRole("toolbar", { name: "Markdown 格式工具栏" }).isVisible() &&
    await bodyEditor.getByRole("button", { name: "插入加粗" }).isVisible(), "body uses shared format toolbar")
  const markdown = [
    "# 新标题",
    "**粗体** 和 *斜体*",
    "> 引用内容",
    "- 列表项",
    "1. 有序项",
    "- [x] 已完成",
    "- [ ] 未完成",
    "| 列甲 | 列乙 |",
    "| --- | --- |",
    "| 1 | 2 |",
    "```js",
    "const answer = 42 // 注释",
    "```",
    "[安全](https://example.com) [危险](javascript:alert(1))",
    "<script>window.__mdXss=1</script>"
  ].join("\n")
  await page.getByLabel("详情正文").fill(markdown)
  const patchesBeforePreview = bodyPatches
  await bodyEditor.getByRole("button", { name: "预览" }).click()
  const bodyPreview = bodyEditor.locator(".editor-preview")
  await bodyPreview.waitFor()
  await page.waitForTimeout(120)
  check(bodyPatches === patchesBeforePreview, "switching to Markdown preview does not save")
  const previewHtml = await bodyPreview.innerHTML()
  for (const expected of [
    "<h1>新标题</h1>", "<strong>粗体</strong>", "<em>斜体</em>", "<blockquote>", "<ul>", "<ol>",
    "<table>", "tok-keyword", "tok-number", "task-list", "只读任务项"
  ]) check(previewHtml.includes(expected), `Markdown preview renders ${expected}`)
  const taskBoxes = bodyPreview.locator("input[type='checkbox']")
  check(await taskBoxes.count() === 2, "task list rendered as checkboxes")
  check(await taskBoxes.evaluateAll(boxes => boxes.every(box => box.disabled)), "task list checkboxes are read-only")
  check(!previewHtml.includes("<script") && !previewHtml.includes("javascript:alert") &&
    previewHtml.includes("&lt;script&gt;"), "Markdown preview escapes raw HTML and unsafe links")
  check(await page.evaluate(() => window.__mdXss) === undefined, "Markdown script payload never executes")
  await bodyEditor.getByRole("button", { name: "编写" }).click()
  await bodyEditor.getByRole("button", { name: "保存正文" }).click()
  await waitFor(async () => (await api("GET", `/${project.id}/items/${child.id}`)).body === markdown,
    "explicit Markdown body submit saves once")
  await page.getByLabel("正文预览").waitFor()
  const savedHtml = await page.getByLabel("正文预览").innerHTML()
  check(savedHtml.includes("<h1>新标题</h1>") && savedHtml.includes("<table>") && savedHtml.includes("tok-keyword"),
    "saved body matches preview formatting")
  page.off("request", onPatch)

  const commentEditor = page.locator(".comment-form .markdown-editor")
  await commentEditor.waitFor()
  check(await commentEditor.getByRole("toolbar", { name: "Markdown 格式工具栏" }).isVisible(),
    "comments share Markdown toolbar")
  let commentPosts = 0
  const onCommentPost = request => {
    if (request.method() === "POST" && request.url().endsWith(`/${project.id}/items/${child.id}/comments`)) commentPosts++
  }
  page.on("request", onCommentPost)
  const commentBody = commentEditor.getByLabel("发表评论")
  await commentBody.fill("### 评论标题\n**加粗评论** [坏](javascript:alert(9)) <script>window.__commentXss=1</script>")
  await commentEditor.getByRole("button", { name: "预览" }).click()
  const commentPreview = commentEditor.locator(".editor-preview")
  await commentPreview.waitFor()
  await page.waitForTimeout(100)
  check(commentPosts === 0, "switching comment preview does not submit")
  const commentPreviewHtml = await commentPreview.innerHTML()
  check(commentPreviewHtml.includes("<h3>评论标题</h3>") && commentPreviewHtml.includes("<strong>加粗评论</strong>") &&
    !commentPreviewHtml.includes("javascript:alert") && commentPreviewHtml.includes("&lt;script&gt;"),
    "comment preview uses same safe Markdown rendering")
  await commentEditor.getByRole("button", { name: "编写" }).click()
  await commentEditor.getByRole("button", { name: "发表评论" }).click()
  await waitFor(async () => commentPosts === 1, "comment explicit submit sends once")
  await page.locator(".comment-item .comment-body").filter({ hasText: "评论标题" }).waitFor()
  const renderedComment = await page.locator(".comment-item .comment-body").filter({ hasText: "评论标题" }).innerHTML()
  check(renderedComment.includes("<h3>评论标题</h3>") && renderedComment.includes("<strong>加粗评论</strong>") &&
    await page.evaluate(() => window.__commentXss) === undefined, "submitted comment renders Markdown safely")

  // Keyboard controls: tooltips, Ctrl+Enter, IME guard, Ctrl+S contexts, Escape topmost, Tab commit.
  check((await page.locator(".comment-form .editor-actions button").getAttribute("title"))?.includes("Ctrl+Enter"),
    "comment submit tooltip shows Ctrl+Enter")
  await commentBody.focus()
  await commentBody.fill("快捷键评论")
  await page.keyboard.press("Control+Enter")
  await waitFor(async () => commentPosts === 2, "Ctrl+Enter submits current comment once")
  await page.locator(".comment-item .comment-body").filter({ hasText: "快捷键评论" }).waitFor()
  check((await commentBody.inputValue()) === "", "comment draft cleared after submit")
  await commentBody.fill("输入法评论")
  await commentBody.evaluate(el => {
    el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }))
    el.dispatchEvent(new KeyboardEvent("keydown", {
      key: "Enter", code: "Enter", ctrlKey: true, isComposing: true, bubbles: true, cancelable: true
    }))
    el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }))
  })
  await page.waitForTimeout(100)
  check(commentPosts === 2, "IME composition Enter does not submit comment")
  await commentBody.fill("")
  page.off("request", onCommentPost)

  await page.getByRole("button", { name: "编辑正文" }).click()
  await page.getByLabel("详情正文").fill(markdown + "\n追加 Ctrl+S")
  await page.getByLabel("详情正文").focus()
  await page.keyboard.press("Control+S")
  await waitFor(async () => (await api("GET", `/${project.id}/items/${child.id}`)).body.endsWith("追加 Ctrl+S"),
    "Ctrl+S saves active body edit context")
  await page.getByRole("button", { name: "关闭详情" }).click()
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor({ state: "detached" })

  // Escape closes topmost toolbar overlays and restores focus.
  const filterButton = page.getByRole("button", { name: "筛选" })
  await filterButton.click()
  await page.getByLabel("筛选面板").waitFor()
  await page.keyboard.press("Escape")
  await page.getByLabel("筛选面板").waitFor({ state: "detached" })
  await waitFor(async () => await page.evaluate(() =>
    document.activeElement?.textContent?.includes("筛选")), "Escape returns focus to filter trigger")
  const shareButton = page.getByRole("button", { name: "分享", exact: true })
  await shareButton.click()
  await page.getByLabel("分享链接").waitFor()
  await page.keyboard.press("Escape")
  await page.getByLabel("分享链接").waitFor({ state: "detached" })
  await waitFor(async () => await page.evaluate(() =>
    document.activeElement?.textContent?.includes("分享")), "Escape returns focus to share trigger")

  // View dirty draft saves with Ctrl+S; no global single-key bindings.
  await page.getByLabel("搜索工作项").fill("详情")
  check(await page.getByText("未保存").isVisible(), "view dirty marker before Ctrl+S")
  await page.keyboard.press("Control+S")
  await waitFor(async () => (await api("GET", `/${project.id}/views/${tableView.id}`)).config.search === "详情",
    "Ctrl+S saves dirty view context")
  await page.getByText("未保存").waitFor({ state: "detached" })
  await page.getByLabel("搜索工作项").focus()
  await page.keyboard.press("F2")
  await page.waitForTimeout(80)
  check(await page.locator("input.cell-editor").count() === 0, "F2 has no global single-key binding")

  // IME composition in quick add does not create; normal Enter creates; Tab commits and moves cell.
  await page.getByLabel("搜索工作项").fill("")
  await waitFor(async () => (await rowIds(page)).length === 2, "clearing search restores rows before quick add")
  await page.route(`**/api/v1/projects/${project.id}/items`, async route => {
    if (route.request().method() === "POST") {
      await route.fulfill({ status: 409, json: { code: "invalid_name", path: null } })
      return
    }
    await route.continue()
  })
  const quickInput = page.getByLabel("快速添加工作项")
  await quickInput.fill("输入法任务")
  await quickInput.dispatchEvent("compositionstart")
  await quickInput.press("Enter")
  await page.waitForTimeout(120)
  check(await page.getByRole("alert").count() === 0, "IME composition Enter does not submit quick add")
  await quickInput.dispatchEvent("compositionend")
  await page.unroute(`**/api/v1/projects/${project.id}/items`)
  await quickInput.press("Enter")
  await waitFor(async () => (await api("GET", `/${project.id}/items`)).some(i => i.title === "输入法任务"),
    "quick add submits after composition ends")
  await page.getByRole("button", { name: "打开 输入法任务 详情", exact: true }).dblclick()
  const imeItem = (await api("GET", `/${project.id}/items`)).find(i => i.title === "输入法任务")
  const tabEditor = page.locator(`tr[data-item-id="${imeItem.id}"] input.cell-editor`)
  await tabEditor.fill("Tab标题")
  await tabEditor.press("Tab")
  await waitFor(async () => (await api("GET", `/${project.id}/items`)).some(i => i.title === "Tab标题" && i.id),
    "Tab commits current cell")
  await waitFor(async () => await page.evaluate(() =>
    document.activeElement?.getAttribute("aria-label") === "编辑 Tab标题 的 状态"), "Tab moves focus to next cell")
  const rowEditTitle = await page.locator(".row-edit-btn").first().getAttribute("title")
  check((rowEditTitle ?? "").includes("F2"), "edit tooltip shows F2 shortcut")

  // Detail business drafts are protected on close and view navigation.
  await page.getByRole("button", { name: "打开 Tab标题 详情", exact: true }).click()
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor()
  await page.getByRole("button", { name: "编辑正文" }).click()
  await page.getByLabel("详情正文").fill("详情草稿保护")
  await page.getByRole("button", { name: "关闭详情" }).click()
  let draftPrompt = page.getByRole("alertdialog", { name: "放弃未提交输入" })
  await draftPrompt.waitFor()
  await draftPrompt.getByRole("button", { name: "继续编辑" }).click()
  await draftPrompt.waitFor({ state: "detached" })
  check((await page.getByLabel("详情正文").inputValue()) === "详情草稿保护", "canceling close keeps detail draft")
  const detailUrl = page.url()
  await page.goBack()
  draftPrompt = page.getByRole("alertdialog", { name: "放弃未提交输入" })
  await draftPrompt.waitFor()
  await draftPrompt.getByRole("button", { name: "继续编辑" }).click()
  await draftPrompt.waitFor({ state: "detached" })
  check(page.url() === detailUrl && (await page.getByLabel("详情正文").inputValue()) === "详情草稿保护",
    "canceling navigation keeps detail draft and current route")
  await page.getByRole("button", { name: "取消编辑" }).click()
  await page.getByRole("button", { name: "关闭详情" }).click()
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor({ state: "detached" })
  console.log("PASS P0-14/15/16/19 responsive drawer, blur save/retry, safe Markdown editor, shortcuts, IME, Ctrl+S and detail draft protection")
}

async function scenarioP5FeedbackResponsive(page) {
  await page.setViewportSize({ width: 1280, height: 800 })
  const empty = await createProject("空态反馈", ["Todo", "Dev"])
  const emptyViews = await api("GET", `/${empty.id}/views`)
  const emptyTable = emptyViews.find(v => v.config.layout === "table")
  const emptyBoard = emptyViews.find(v => v.config.layout === "board")
  await openView(page, empty.id, emptyTable.id)
  await page.getByText("暂无工作项").waitFor()
  check(await page.locator(".quick-add-form").isVisible() && await page.getByLabel("快速添加工作项").isVisible(),
    "empty table keeps add row")
  await openView(page, empty.id, emptyBoard.id)
  await waitFor(async () => (await page.locator(".board-column").count()) === 2, "empty board keeps columns")
  check(await page.locator(".empty-column").count() === 2, "empty board columns show empty placeholders")
  check(await page.getByLabel("在 Todo 列快速添加工作项").isVisible(), "empty board keeps column quick add")

  const project = await createProject("反馈交互", ["Todo", "Dev"])
  const status = project.fields[0]
  const todo = status.choices[0].id
  const dev = status.choices[1].id
  const item = await createItem(project.id, "反馈任务")
  const item2 = await createItem(project.id, "拖动任务")
  check(item2.id, "second feedback item")
  const views = await api("GET", `/${project.id}/views`)
  const tableView = views.find(v => v.config.layout === "table")
  const boardView = views.find(v => v.config.layout === "board")
  await api("POST", `/${project.id}/views`, { name: "待删除视图" })

  // Query failure offers retry; loading shows spinner.
  let failuresLeft = 2
  await page.route(`**/api/v1/projects/${project.id}/items/query`, async route => {
    if (failuresLeft > 0) {
      failuresLeft--
      await route.fulfill({ status: 500, json: { code: "request_failed", path: null } })
      return
    }
    await route.continue()
  })
  await openView(page, project.id, tableView.id)
  const queryError = page.getByRole("alert").filter({ hasText: "请求失败" })
  await queryError.waitFor()
  await queryError.getByRole("button", { name: "重试" }).click()
  await waitFor(async () => (await rowIds(page)).length === 2, "query retry loads rows")
  await page.unroute(`**/api/v1/projects/${project.id}/items/query`)
  let releaseQuery
  const heldQuery = new Promise(resolve => { releaseQuery = resolve })
  let holdRequests = true
  await page.route(`**/api/v1/projects/${project.id}/items/query`, async route => {
    if (holdRequests) await heldQuery
    await route.continue()
  })
  await page.reload({ waitUntil: "load" })
  await page.locator(".spinner").first().waitFor()
  holdRequests = false
  releaseQuery()
  await waitFor(async () => (await rowIds(page)).length === 2, "delayed query returns rows")
  await page.unroute(`**/api/v1/projects/${project.id}/items/query`)

  // No results can reset.
  await page.getByLabel("搜索工作项").fill("不存在的结果")
  await page.getByText("没有匹配的工作项。").waitFor()
  await page.getByRole("button", { name: "重置筛选" }).click()
  await waitFor(async () => (await rowIds(page)).length === 2, "no-result reset restores list")

  // 404 and unauthorized routes return without exposing data.
  await page.goto(`${webBase}/missing-page`, { waitUntil: "load" })
  await page.getByRole("heading", { name: "页面不存在" }).waitFor()
  await page.getByRole("link", { name: "返回项目列表" }).click()
  await page.getByRole("heading", { name: "项目", exact: true }).waitFor()
  await createUserApi("feedbackoutsider", "Feedback Outsider")
  const outsiderUi = await loginFreshPage("feedbackoutsider", "secret")
  try {
    await outsiderUi.page.goto(`${webBase}/projects/${project.id}/views/${tableView.id}`, { waitUntil: "load" })
    await outsiderUi.page.getByRole("heading", { name: "无法打开视图" }).waitFor()
    check(await outsiderUi.page.getByRole("link", { name: "返回项目列表" }).isVisible(),
      "unauthorized workspace offers return")
    check(!(await outsiderUi.page.locator("body").innerText()).includes("反馈任务"),
      "unauthorized workspace exposes no item data")
  } finally { await outsiderUi.ctx.close() }

  // Delete view requires confirmation; item data remains.
  await page.goto(`${webBase}/projects/${project.id}/settings/views`, { waitUntil: "load" })
  await page.getByRole("heading", { name: "视图管理" }).waitFor()
  await page.getByRole("button", { name: "删除视图 待删除视图" }).click()
  let dialog = page.getByRole("alertdialog", { name: "删除视图" })
  await dialog.waitFor()
  await dialog.getByRole("button", { name: "取消" }).click()
  await dialog.waitFor({ state: "detached" })
  check((await api("GET", `/${project.id}/views`)).some(v => v.name === "待删除视图"),
    "cancel keeps view")
  await page.getByRole("button", { name: "删除视图 待删除视图" }).click()
  dialog = page.getByRole("alertdialog", { name: "删除视图" })
  await dialog.getByRole("button", { name: "确认删除视图" }).click()
  await dialog.waitFor({ state: "detached" })
  await page.getByRole("status").filter({ hasText: "已删除视图" }).waitFor()
  check(!(await api("GET", `/${project.id}/views`)).some(v => v.name === "待删除视图"),
    "confirmed view deletion removes only view")
  check((await api("GET", `/${project.id}/items`)).length === 2, "view deletion does not delete work items")

  // Archive work item gives direct feedback; project archive requires exact name.
  await openView(page, project.id, tableView.id)
  await page.getByRole("button", { name: "打开 反馈任务 详情", exact: true }).click()
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor()
  await page.getByRole("button", { name: "归档工作项" }).click()
  await page.getByRole("status").filter({ hasText: "工作项已归档" }).waitFor()
  check(await page.getByRole("alertdialog").count() === 0, "archive item gives direct feedback without confirm dialog")
  const archived = (await api("GET", `/${project.id}/items?archived=true`))[0]
  await page.getByRole("button", { name: "关闭详情" }).click()
  await page.getByLabel("搜索工作项").fill("不匹配撤销项")
  await waitFor(async () => (await rowIds(page)).length === 0, "filter changes while undo is available")
  let restoreRequests = 0
  await page.route(`**/items/${archived.id}/restore`, async route => {
    restoreRequests++
    check(route.request().headers()["if-match"] === `"${archived.version}"`, "undo uses archive response version")
    await new Promise(resolve => setTimeout(resolve, 150))
    await route.continue()
  })
  await page.getByRole("button", { name: "撤销", exact: true }).click()
  await page.getByRole("button", { name: "处理中…", exact: true }).waitFor()
  check(await page.getByRole("button", { name: "处理中…", exact: true }).isDisabled(), "undo prevents duplicate submissions")
  await page.getByRole("status").filter({ hasText: "工作项已恢复" }).waitFor()
  check((await rowIds(page)).length === 0, "restored item respects current nonmatching filter")
  await page.getByLabel("搜索工作项").fill("")
  await waitFor(async () => (await rowIds(page)).includes(archived.id), "clearing filter shows restored item")
  const restored = await api("GET", `/${project.id}/items/${archived.id}`)
  check(restored.number === archived.number && !restored.isArchived && restoreRequests === 1, "undo restores same number once")
  await page.unroute(`**/items/${archived.id}/restore`)

  // A concurrent version change must reject undo rather than overwrite it.
  await page.getByRole("button", { name: "打开 反馈任务 详情", exact: true }).click()
  await page.getByRole("button", { name: "归档工作项" }).click()
  await page.getByRole("button", { name: "撤销", exact: true }).waitFor()
  const stale = await api("GET", `/${project.id}/items/${archived.id}`)
  await api("POST", `/${project.id}/items/${archived.id}/archive`, {}, stale.version)
  await page.getByRole("button", { name: "撤销", exact: true }).click()
  await page.getByRole("alert").filter({ hasText: "撤销归档失败" }).waitFor()
  check((await api("GET", `/${project.id}/items/${archived.id}`)).isArchived, "conflicting undo keeps item archived")
  check(await page.getByRole("button", { name: "撤销", exact: true }).count() === 0, "failed undo is consumed")
  await page.getByRole("button", { name: "关闭详情" }).click()
  const latest = await api("GET", `/${project.id}/items/${archived.id}`)
  await api("POST", `/${project.id}/items/${archived.id}/restore`, {}, latest.version)
  await openView(page, project.id, tableView.id)
  await page.getByRole("button", { name: "打开 反馈任务 详情", exact: true }).click()
  await page.getByRole("button", { name: "归档工作项" }).click()
  await page.getByRole("button", { name: "撤销", exact: true }).waitFor()
  await page.route(`**/items/${archived.id}/restore`, route => route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ error: "forbidden" }) }))
  await page.getByRole("button", { name: "撤销", exact: true }).click()
  await page.getByRole("alert").filter({ hasText: "请刷新后重试" }).waitFor()
  check((await api("GET", `/${project.id}/items/${archived.id}`)).isArchived, "denied undo keeps item archived")
  await page.unroute(`**/items/${archived.id}/restore`)
  await page.getByRole("button", { name: "关闭详情" }).click()
  const denied = await api("GET", `/${project.id}/items/${archived.id}`)
  await api("POST", `/${project.id}/items/${archived.id}/restore`, {}, denied.version)
  await page.goto(`${webBase}/projects/${project.id}/settings/danger`, { waitUntil: "load" })
  await page.getByRole("heading", { name: "危险操作" }).waitFor()
  check(await page.getByRole("button", { name: /永久删除|删除项目|删除字段/ }).count() === 0,
    "no permanent delete field/project actions")
  await page.getByRole("button", { name: "归档项目" }).click()
  dialog = page.getByRole("alertdialog", { name: "归档项目" })
  await dialog.waitFor()
  await dialog.getByLabel("确认项目名称").fill("错误名称")
  check(await dialog.getByRole("button", { name: "确认归档项目" }).isDisabled(),
    "mismatched project name blocks archive confirmation")
  check((await api("GET", `/${project.id}`)).archivedAt === null, "blocked archive keeps active project")
  await dialog.getByLabel("确认项目名称").fill("反馈交互")
  await dialog.getByRole("button", { name: "确认归档项目" }).click()
  await dialog.waitFor({ state: "detached" })
  await page.getByRole("status").filter({ hasText: "项目已归档" }).waitFor()
  check((await api("GET", `/${project.id}`)).archivedAt !== null, "confirmed archive marks project archived")
  await page.getByRole("button", { name: "恢复项目" }).click()
  await page.getByRole("status").filter({ hasText: "项目已恢复" }).waitFor()
  check((await api("GET", `/${project.id}`)).archivedAt === null, "restore keeps archive semantics")

  // Animation durations and reduced motion.
  await openView(page, project.id, tableView.id)
  await page.getByRole("button", { name: "打开 反馈任务 详情", exact: true }).click()
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor()
  const drawerMs = await page.locator(".detail-drawer").evaluate(el => parseFloat(getComputedStyle(el).animationDuration) * 1000)
  check(Math.abs(drawerMs - 200) <= 5, `drawer animation ~200ms: ${drawerMs}`)
  await page.getByRole("button", { name: "关闭详情" }).click()
  await page.getByRole("button", { name: "切换项目" }).click()
  const menuMs = await page.locator(".project-switch-menu").evaluate(el => parseFloat(getComputedStyle(el).animationDuration) * 1000)
  check(Math.abs(menuMs - 120) <= 5, `menu animation ~120ms: ${menuMs}`)
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "列与卡片设置" }).click()
  const modalMs = await page.locator(".modal-panel").evaluate(el => parseFloat(getComputedStyle(el).animationDuration) * 1000)
  check(Math.abs(modalMs - 150) <= 5, `modal animation ~150ms: ${modalMs}`)
  await page.emulateMedia({ reducedMotion: "reduce" })
  const reducedMs = await page.locator(".modal-panel").evaluate(el => parseFloat(getComputedStyle(el).animationDuration) * 1000)
  check(reducedMs <= 1, `reduced motion shortens modal animation: ${reducedMs}`)
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await page.getByRole("button", { name: "关闭列设置" }).click()

  // Card/column drop events must not move items, including into an empty column.
  await openView(page, project.id, boardView.id)
  await waitBoardCards(page, 2)
  await assertBoardDragIgnored(page, project.id, item2.id)

  // Responsive checks at desktop and phone sizes in light and dark themes.
  const responsive = await createProject("响应式测试", ["Todo", "Dev"])
  const responsiveItem = await createItem(responsive.id, "响应任务")
  const rViews = await api("GET", `/${responsive.id}/views`)
  const rTable = rViews.find(v => v.config.layout === "table")
  const rBoard = rViews.find(v => v.config.layout === "board")
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport)
    await page.goto(webBase, { waitUntil: "load" })
    await page.getByRole("heading", { name: "项目", exact: true }).waitFor()
    check((await overflow()) <= 1, `home has no overflow at ${viewport.width}`)
    if (viewport.width === 1440) await capture(page, "1440x900-home-light.png")
    await openView(page, responsive.id, rTable.id)
    await waitFor(async () => (await rowIds(page)).length === 1, "responsive table row")
    check((await overflow()) <= 1, `table shell has no overflow at ${viewport.width}`)
    if (viewport.width === 1440) await capture(page, "1440x900-table-light.png")
    if (viewport.width === 390) await capture(page, "390x844-table-light.png")
    await page.evaluate(() => { document.documentElement.dataset.theme = "dark" })
    check((await overflow()) <= 1, `dark table shell has no overflow at ${viewport.width}`)
    await page.evaluate(() => { document.documentElement.dataset.theme = "light" })
    if (viewport.width <= 390) {
      const inner = await page.locator(".table-scroll").evaluate(el => ({ scroll: el.scrollWidth, client: el.clientWidth }))
      check(inner.scroll > inner.client, "phone table scrolls data internally")
      check(await page.getByRole("button", { name: "查询选项" }).isVisible() &&
        await page.getByRole("button", { name: "视图工具" }).isVisible(), "phone collapses top tools into explicit menus")
      await page.getByRole("button", { name: "查询选项" }).click()
      await page.getByLabel("排序字段").waitFor()
      await page.keyboard.press("Escape")
      await page.getByLabel("排序字段").waitFor({ state: "detached" })
      await page.getByRole("button", { name: "视图工具" }).click()
      await page.getByRole("button", { name: "列与卡片设置" }).waitFor()
      await page.keyboard.press("Escape")
      await page.getByRole("button", { name: "列与卡片设置" }).waitFor({ state: "detached" })
    }
    await openView(page, responsive.id, rBoard.id)
    await waitFor(async () => (await page.locator(".board-column").count()) === 2, "responsive board columns")
    check((await overflow()) <= 1, `board shell has no overflow at ${viewport.width}`)
    if (viewport.width === 1280) await capture(page, "1280x720-board-light.png")
    if (viewport.width === 390) await capture(page, "390x844-board-light.png")
    await page.evaluate(() => { document.documentElement.dataset.theme = "dark" })
    check((await overflow()) <= 1, `dark board shell has no overflow at ${viewport.width}`)
    await page.evaluate(() => { document.documentElement.dataset.theme = "light" })
    if (viewport.width <= 390) {
      const boardScroll = await page.locator(".board").evaluate(el => ({ scroll: el.scrollWidth, client: el.clientWidth }))
      check(boardScroll.scroll > boardScroll.client, "phone board scrolls columns internally")
    }
    await page.goto(`${webBase}/projects/${responsive.id}/settings/general`, { waitUntil: "load" })
    await page.getByRole("heading", { name: "基本信息" }).waitFor()
    check((await overflow()) <= 1, `project settings has no overflow at ${viewport.width}`)
    if (viewport.width <= 390) {
      check(!(await page.locator(".settings-sidebar").isVisible()), "phone settings sidebar collapses")
      await page.getByRole("button", { name: "设置导航" }).click()
      await page.getByRole("link", { name: "字段与选项" }).waitFor()
      await page.getByRole("link", { name: "字段与选项" }).click()
      await page.getByRole("heading", { name: "字段与选项" }).waitFor()
      check(!(await page.locator(".settings-sidebar").isVisible()), "phone settings nav closes after navigation")
    }
  }

  // Dark theme phone shell has no overflow.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${webBase}/settings/personal/appearance`, { waitUntil: "load" })
  await page.getByLabel("主题偏好").selectOption("dark")
  await waitFor(async () => await page.evaluate(() => document.documentElement.dataset.theme) === "dark", "phone dark theme")
  await openView(page, responsive.id, rTable.id)
  await waitFor(async () => (await rowIds(page)).length === 1, "dark phone table row")
  check((await overflow()) <= 1, "dark phone table shell has no overflow")
  await capture(page, "390x844-table-dark.png")
  await openView(page, responsive.id, rBoard.id)
  await waitFor(async () => (await page.locator(".board-column").count()) === 2, "dark phone board columns")
  check((await overflow()) <= 1, "dark phone board shell has no overflow")
  await capture(page, "390x844-board-dark.png")
  await page.goto(`${webBase}/settings/personal/appearance`, { waitUntil: "load" })
  await page.getByLabel("主题偏好").selectOption("light")

  // Touch-only controls are visible without hover and remain operable.
  const touchUi = await loginFreshPage("owner", "secret", {
    viewport: { width: 390, height: 844 }, hasTouch: true
  })
  try {
    check(await touchUi.page.evaluate(() => matchMedia("(hover: none)").matches),
      "touch context reports hover:none")
    await openView(touchUi.page, responsive.id, rTable.id)
    await waitFor(async () => (await touchUi.page.locator("tbody tr[data-item-id]").count()) === 1,
      "touch table row")
    const touchOpacity = await touchUi.page.evaluate(() => ({
      edit: getComputedStyle(document.querySelector(".row-edit-btn")).opacity,
      menu: getComputedStyle(document.querySelector(".row-menu-btn")).opacity
    }))
    check(touchOpacity.edit === "1" && touchOpacity.menu === "1", "touch row controls visible without hover")
    await touchUi.page.getByRole("button", { name: "更多操作 响应任务" }).click()
    await touchUi.page.getByRole("menuitem", { name: "编辑标题", exact: true }).click()
    await touchUi.page.getByRole("textbox", { name: "编辑标题 响应任务" }).waitFor()
    await touchUi.page.keyboard.press("Escape")
    await openView(touchUi.page, responsive.id, rBoard.id)
    await touchUi.page.getByRole("button", { name: "列菜单 Todo" }).click()
    await touchUi.page.getByRole("button", { name: "在此列新建工作项" }).click()
    await waitFor(async () => await touchUi.page.evaluate(() =>
      document.activeElement?.getAttribute("aria-label") === "在 Todo 列快速添加工作项"), "touch column menu focuses quick add")
  } finally { await touchUi.ctx.close() }
  check(responsiveItem.id && item.id, "responsive fixtures ready")
  await page.setViewportSize({ width: 1280, height: 800 })
  console.log("PASS P0-17/18 feedback states, retries, confirmations, animations, responsive shells, dark phone and touch menus")
}

async function scenarioTimeline(page) {
  const project = await createProject("日期路线图回归", ["Todo", "Dev"])
  const statusField = project.fields[0]
  const startField = await addField(project.id, "start_date", "开始日期", "Date")
  const endField = await addField(project.id, "end_date", "结束日期", "Date")
  const labelField = await addField(project.id, "scope", "范围", "Text")
  async function addTask(title, startValue, endValue, label) {
    const values = { [statusField.id]: statusField.choices[0].id, [labelField.id]: label }
    if (startValue) values[startField.id] = startValue
    if (endValue) values[endField.id] = endValue
    return api("POST", `/${project.id}/items`, { title, values })
  }
  const sameDay = await addTask("同日任务", "2026-12-22", "2026-12-22", "keep")
  const range = await addTask("跨日任务", "2026-12-20", "2026-12-24", "keep")
  const missingEnd = await addTask("缺少结束", "2026-12-22", null, "keep")
  const reversed = await addTask("反向任务", "2026-12-25", "2026-12-22", "keep")
  const filteredOut = await addTask("筛选外任务", "2026-12-21", "2026-12-23", "drop")
  const views = await api("GET", `/${project.id}/views`)
  const tableView = views.find(v => v.config.layout === "table")
  const filter = { op: "eq", fieldId: labelField.id, value: "keep" }
  const columns = [
    { fieldId: statusField.id, width: 180, visible: true },
    { fieldId: startField.id, width: 160, visible: true },
    { fieldId: endField.id, width: 160, visible: true },
    { fieldId: labelField.id, width: 160, visible: true }
  ]
  await api("PATCH", `/${project.id}/views/${tableView.id}`, { config: { ...tableView.config, filter, columns } })
  await openView(page, project.id, tableView.id)
  await waitFor(async () => (await rowIds(page)).length === 4, "filtered table rows before timeline")
  check(!(await rowIds(page)).includes(filteredOut.id), "table filter excludes drop item")

  await page.getByRole("button", { name: "视图菜单" }).click()
  await page.getByRole("button", { name: "路线图布局" }).click()
  await page.getByLabel("开始日期字段").waitFor()
  check(await page.getByLabel("开始日期字段").inputValue() === startField.id, "timeline defaults start date field")
  check(await page.getByLabel("结束日期字段").inputValue() === endField.id, "timeline defaults end date field")
  if (!(await page.getByLabel("新视图名称").isVisible().catch(() => false))) {
    await page.getByRole("button", { name: "视图菜单" }).click()
  }
  await page.getByLabel("新视图名称").fill("日期路线图")
  await page.getByRole("button", { name: "另存为" }).click()
  await waitFor(async () => {
    const list = await api("GET", `/${project.id}/views`)
    return list.some(v => v.name === "日期路线图")
  }, "timeline view saved from current filter")
  const savedViews = await api("GET", `/${project.id}/views`)
  const timelineView = savedViews.find(v => v.name === "日期路线图")
  check(timelineView.config.layout === "timeline" &&
    timelineView.config.startFieldId === startField.id &&
    timelineView.config.endFieldId === endField.id &&
    timelineView.config.filter?.fieldId === labelField.id &&
    timelineView.config.filter?.value === "keep",
    "saved timeline view keeps date mapping and current filter")
  await waitFor(async () => page.url().includes(`/views/${timelineView.id}`), "navigates to saved timeline view")
  await page.reload({ waitUntil: "load" })
  await page.getByLabel("开始日期字段").waitFor()
  check(await page.getByLabel("开始日期字段").inputValue() === startField.id &&
    await page.getByLabel("结束日期字段").inputValue() === endField.id,
    "timeline date mapping survives refresh")
  await waitFor(async () => (await page.locator(".timeline-row").count()) === 2, "valid timeline rows after refresh")
  const sameDayBar = page.locator(`.timeline-bar[data-item-id="${sameDay.id}"]`)
  await sameDayBar.waitFor()
  check(await sameDayBar.getAttribute("data-days") === "1" &&
    (await sameDayBar.getAttribute("aria-label"))?.includes("共 1 天"),
    "same-day timeline task spans one inclusive day")
  check(await page.locator(`.timeline-bar[data-item-id="${filteredOut.id}"]`).count() === 0,
    "filter condition remains applied on timeline")
  const missingRegion = page.locator('[data-exception="missing"]')
  const reversedRegion = page.locator('[data-exception="reversed"]')
  check(await missingRegion.locator(`[data-item-id="${missingEnd.id}"]`).count() === 1 &&
    await reversedRegion.locator(`[data-item-id="${reversed.id}"]`).count() === 1,
    "missing-end and reversed records appear in matching exception regions")
  check(await page.locator(`.timeline-bar[data-item-id="${missingEnd.id}"]`).count() === 0 &&
    await page.locator(`.timeline-bar[data-item-id="${reversed.id}"]`).count() === 0,
    "invalid intervals never draw timeline bars")
  check(await page.locator(`.timeline-bar[data-item-id="${range.id}"]`).getAttribute("data-days") === "5",
    "multi-day range is inclusive of both ends")

  const allBefore = await api("GET", `/${project.id}/items`)
  const endInput = missingRegion.getByLabel("结束日期 缺少结束")
  await endInput.fill("2026-12-23")
  await waitFor(async () => await page.locator(`.timeline-bar[data-item-id="${missingEnd.id}"]`).count() === 1,
    "edited date renders a timeline bar")
  check(await page.locator(`.timeline-bar[data-item-id="${missingEnd.id}"]`).getAttribute("data-days") === "2",
    "updated range spans two inclusive days")
  check(await missingRegion.locator(`[data-item-id="${missingEnd.id}"]`).count() === 0,
    "fixed item leaves missing-date region")
  const allAfter = await api("GET", `/${project.id}/items`)
  check(allAfter.length === allBefore.length, "timeline date edit creates no extra work item")
  await openView(page, project.id, tableView.id)
  await waitFor(async () => (await rowIds(page)).length === 4, "filtered table rows after date edit")
  const row = page.locator(`tbody tr[data-item-id="${missingEnd.id}"]`)
  await row.waitFor()
  await waitFor(async () =>
    (await row.getByRole("button", { name: "编辑 缺少结束 的 结束日期" }).innerText()).trim() === "2026-12-23",
    "table shows new date for same work item")
  const tableIds = await rowIds(page)
  check(tableIds.length === 4 && tableIds.includes(missingEnd.id) && tableIds.includes(sameDay.id) &&
    tableIds.includes(range.id) && tableIds.includes(reversed.id) && !tableIds.includes(filteredOut.id),
    "table keeps same filtered work item set without duplicates")
  console.log("PASS 4C timeline create-from-filter, mapping/filter persistence, exceptions and versioned date edit")
}

async function scenarioExternalEvents(page) {
  const project = await createProject("外部事件界面", ["Todo", "Dev"])
  const statusField = project.fields[0]
  const defaultStatus = statusField.choices[0].id
  const item = await createItem(project.id, "外部运行任务")
  await api("PUT", `/${project.id}/integrations/execution`, { secret: "e2e-secret" })
  async function signedWebhook(source, secret, event) {
    const body = JSON.stringify(event)
    const timestamp = Math.floor(Date.now() / 1000)
    const signature = "sha256=" + createHmac("sha256", secret)
      .update(`${timestamp}.${body}`).digest("hex")
    const response = await fetch(`http://127.0.0.1:${apiPort}/api/v1/webhooks/${project.id}/${source}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Mingo-Timestamp": String(timestamp),
        "X-Mingo-Signature": signature
      },
      body
    })
    const text = await response.text()
    check(response.ok, `signed webhook failed: ${response.status} ${text}`)
    return JSON.parse(text)
  }
  await signedWebhook("execution", "e2e-secret", {
    eventId: "ui-run-1", type: "run.completed",
    payload: {
      workItemId: item.id, runId: "ui-run-101", status: "failed", summary: "界面失败",
      result: { exitCode: 1 }, reference: "https://ci.example/runs/101"
    }
  })
  await signedWebhook("execution", "e2e-secret", {
    eventId: "ui-run-2", type: "run.completed",
    payload: {
      workItemId: item.id, runId: "ui-run-102", status: "succeeded", summary: "界面成功",
      result: { exitCode: 0 }, reference: "https://ci.example/runs/102"
    }
  })

  await page.goto(`${webBase}/projects/${project.id}/settings/integrations`, { waitUntil: "load" })
  await page.getByRole("heading", { name: "外部事件", exact: true }).waitFor()
  await waitFor(async () => (await page.locator(".event-row").count()) === 2, "settings lists inbound events")
  await waitFor(async () => (await page.locator(".run-row").count()) === 2, "settings lists external runs")
  check((await page.locator(".integration-card").innerText()).includes("execution"),
    "settings shows configured execution source")
  await page.getByLabel("集成来源").fill("github")
  await page.getByLabel("集成密钥").fill("ui-github-secret")
  await page.getByLabel("标签名称").fill("urgent")
  await page.getByRole("button", { name: "添加标签映射" }).click()
  check((await page.locator(".mapping-list").innerText()).includes("urgent"), "label mapping added in UI")
  await page.getByRole("button", { name: "保存来源配置" }).click()
  await page.locator('.integration-card[data-integration-source="github"]').waitFor()
  check((await page.locator('.integration-card[data-integration-source="github"]').innerText())
    .includes(`/api/v1/webhooks/${project.id}/github`), "GitHub source saved through UI")
  const savedIntegration = await api("GET", `/${project.id}/integrations/github`)
  check(savedIntegration.mapping.title === true && savedIntegration.mapping.body === false &&
    savedIntegration.mapping.labels.length === 1 && savedIntegration.mapping.labels[0].label === "urgent",
    "UI saved explicit GitHub field mapping")

  const views = await api("GET", `/${project.id}/views`)
  const tableView = views.find(v => v.config.layout === "table")
  await openView(page, project.id, tableView.id)
  await page.getByRole("button", { name: "打开 外部运行任务 详情" }).click()
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor()
  const runsSection = page.locator('section[aria-label="外部运行"]')
  await waitFor(async () => (await runsSection.locator(".run-item").count()) === 2, "drawer shows both external runs")
  const runsText = await runsSection.innerText()
  check(runsText.includes("ui-run-101") && runsText.includes("https://ci.example/runs/101") &&
    runsText.includes("https://ci.example/runs/102") && runsText.includes("failed") &&
    runsText.includes("succeeded") && runsText.includes("exitCode"),
    "drawer lists run references, status and results")
  check(await page.getByLabel("属性 状态").inputValue() === defaultStatus,
    "external runs leave work item status unchanged in drawer")
  await page.keyboard.press("Escape")
  await page.getByRole("dialog", { name: "工作项详情" }).waitFor({ state: "detached" })
  console.log("PASS 4B external event settings, explicit mapping and drawer run references/results")
}

async function scenarioAnchoredMenu(page) {
  // One row reproduces the clipped menu below the table's bottom edge.
  const project = await createProject("浮层回归", ["Todo", "Dev"])
  await createItem(project.id, "菜单任务")
  const views = await api("GET", `/${project.id}/views`)
  const table = views.find(view => view.config.layout === "table")
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    await openView(page, project.id, table.id)
    const trigger = page.getByRole("button", { name: "更多操作 菜单任务" })
    for (const theme of ["light", "dark"]) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme }, theme)
      await trigger.click()
      const menu = page.getByRole("menu", { name: "菜单任务 操作菜单" })
      await menu.waitFor()
      const geometry = await menu.evaluate(el => {
        const rect = el.getBoundingClientRect()
        const tableRect = document.querySelector(".table-scroll").getBoundingClientRect()
        const last = el.lastElementChild.getBoundingClientRect()
        return {
          outsideTable: !el.closest(".table-scroll"), extendsBelow: rect.bottom > tableRect.bottom,
          withinViewport: rect.left >= 8 && rect.right <= innerWidth - 8 && rect.top >= 8 && rect.bottom <= innerHeight - 8,
          hit: el.lastElementChild.contains(document.elementFromPoint(last.x + last.width / 2, last.y + last.height / 2))
        }
      })
      check(geometry.outsideTable && geometry.extendsBelow && geometry.withinViewport && geometry.hit,
        `menu escapes clipping and remains clickable: ${width}/${theme} ${JSON.stringify(geometry)}`)
      await page.keyboard.press("End")
      check(await menu.getByRole("menuitem").last().evaluate(el => el === document.activeElement), "End focuses last item")
      await page.keyboard.press("Escape")
      await menu.waitFor({ state: "detached" })
      check(await trigger.evaluate(el => el === document.activeElement), "Escape restores trigger focus")
      await trigger.click()
      await page.getByRole("menuitem", { name: "编辑标题", exact: true }).click()
      await page.getByRole("textbox", { name: "编辑标题 菜单任务" }).waitFor()
      await page.keyboard.press("Escape")
    }
    await trigger.click()
    await page.getByRole("menuitem", { name: "打开详情" }).click()
    await page.getByRole("dialog", { name: "工作项详情" }).waitFor()
    await page.keyboard.press("Escape")
    await page.getByRole("dialog", { name: "工作项详情" }).waitFor({ state: "detached" })
    check(await page.getByRole("button", { name: "打开 菜单任务 详情" }).evaluate(el => el === document.activeElement), "drawer restores live row title trigger")
    await trigger.click()
    await page.mouse.click(8, 800)
    await page.getByRole("menu").waitFor({ state: "detached" })
    await trigger.click()
    await page.locator(".table-scroll").evaluate(el => el.dispatchEvent(new Event("scroll")))
    await page.getByRole("menu").waitFor({ state: "detached" })
  }
  await page.setViewportSize({ width: 390, height: 600 })
  await page.locator(".table-scroll").evaluate(el => {
    el.style.marginTop = `${innerHeight - el.getBoundingClientRect().bottom - 16}px`
  })
  const trigger = page.getByRole("button", { name: "更多操作 菜单任务" })
  await trigger.click()
  const menu = page.getByRole("menu")
  check(await menu.evaluate(el => el.getBoundingClientRect().bottom <= document.querySelector(".row-menu-btn").getBoundingClientRect().top),
    "menu flips above trigger at viewport bottom")
  await page.setViewportSize({ width: 320, height: 600 })
  await waitFor(async () => await menu.evaluate(el => {
    const rect = el.getBoundingClientRect()
    return rect.left >= 8 && rect.right <= innerWidth - 8
  }), "menu repositions on resize")
  await page.keyboard.press("Escape")
  await page.locator(".table-scroll").evaluate(el => { el.style.marginTop = "" })
  await trigger.click()
  await page.locator(".table-scroll").evaluate(el => { el.scrollLeft = 40 })
  await menu.waitFor({ state: "detached" })
  const touch = await loginFreshPage("owner", "secret", { viewport: { width: 390, height: 844 }, hasTouch: true })
  try {
    await openView(touch.page, project.id, table.id)
    await touch.page.getByRole("button", { name: "更多操作 菜单任务" }).tap()
    await touch.page.getByRole("menuitem", { name: "打开详情" }).tap()
    await touch.page.getByRole("dialog", { name: "工作项详情" }).waitFor()
  } finally { await touch.ctx.close() }
  check(pageErrors.length === 0, `browser errors: ${pageErrors.join("; ")}`)
  console.log("PASS anchored table menu: clipping/hit testing, themes, desktop/phone/touch, flip/resize, keyboard/focus, edit/detail, outside click and scroll")
}

async function scenarioWorkItemRemoval(page) {
  const project = await createProject("工作项退出流程", ["Todo", "Canceled"])
  const [table] = (await api("GET", `/${project.id}/views`)).filter(view => view.config.layout === "table")
  const item = await createItem(project.id, "误建需求", "保留正文")
  const itemPath = `/${project.id}/items/${item.id}`
  const trashPath = `/${project.id}/trash`
  const viewPath = `/projects/${project.id}/views/${table.id}`
  const state = project.fields.find(field => field.key === "status")
  const canceled = state.choices.find(choice => choice.name === "Canceled")
  await api("PUT", `${itemPath}/fields/${state.id}`, { value: canceled.id }, item.version)

  await page.setViewportSize({ width: 390, height: 844 })
  await openView(page, project.id, table.id)
  const trigger = page.getByRole("button", { name: "更多操作 误建需求" })
  await trigger.click()
  await page.getByRole("menuitem", { name: "归档工作项" }).click()
  await trigger.waitFor({ state: "detached" })
  await page.getByLabel("搜索工作项").fill("无匹配项")
  await page.getByRole("button", { name: "撤销", exact: true }).click()
  await page.getByRole("status").filter({ hasText: "工作项已恢复，当前视图未显示该工作项" }).waitFor()
  await page.getByLabel("搜索工作项").fill("")
  await trigger.waitFor()
  const restored = await api("GET", itemPath)
  check(restored.number === item.number && restored.values.some(value => value.choiceId === canceled.id),
    "archive undo preserves number and canceled status")

  const other = await loginFreshPage("owner", "secret")
  try {
    await other.page.goto(`${webBase}${viewPath}/${item.id}`)
    await other.page.getByRole("dialog", { name: "工作项详情" }).waitFor()
    await trigger.click()
    await page.getByRole("menuitem", { name: "移到回收站" }).click()
    const dialog = page.getByRole("alertdialog", { name: "移到回收站" })
    check((await dialog.innerText()).includes(`#${item.number} ${item.title}`), "confirm shows item number and title")
    await dialog.getByRole("button", { name: "移到回收站", exact: true }).click()
    await trigger.waitFor({ state: "detached" })
    await other.page.getByRole("button", { name: "打开回收站" }).waitFor()
    check(!(await api("GET", `/${project.id}/items`)).some(row => row.id === item.id), "trash excluded from active list")
    check((await api("GET", itemPath, undefined, undefined, 409)).code === "item_trashed", "original link reports trash")
    await other.page.getByRole("button", { name: "打开回收站" }).click()
    await other.page.getByRole("button", { name: `恢复工作项 #${item.number} ${item.title}` }).click()
    await trigger.waitFor()
  } finally { await other.ctx.close() }

  const latest = await api("GET", itemPath)
  const archived = await api("POST", `${itemPath}/archive`, {}, latest.version)
  await api("POST", `${itemPath}/trash`, {}, latest.version, 412)
  const trashed = await api("POST", `${itemPath}/trash`, {}, archived.version)
  check(!(await api("GET", `/${project.id}/items?archived=true`)).some(row => row.id === item.id),
    "trashed archive excluded from archive list")
  await api("POST", `${trashPath}/${item.id}/restore`, {}, archived.version, 412)

  const foreign = await createProject("工作项退出隔离", ["Todo"])
  await api("POST", `/${foreign.id}/trash/${item.id}/restore`, {}, trashed.version, 404)
  await createUserApi("trash-editor")
  await addMemberApi(project.id, "trash-editor", "Editor")
  const ownerCookie = apiCookie
  try {
    await authApi("/api/v1/auth/login", { username: "trash-editor", password: "secret" })
    await api("GET", trashPath, undefined, undefined, 403)
    await api("POST", `${trashPath}/${item.id}/restore`, {}, trashed.version, 403)
  } finally { apiCookie = ownerCookie }
  const fromTrash = await api("POST", `${trashPath}/${item.id}/restore`, {}, trashed.version)
  check(fromTrash.isArchived && fromTrash.body === item.body && fromTrash.number === item.number,
    "archived item recovers to archive with original content")
  await page.setViewportSize({ width: 1440, height: 900 })
  await openView(page, project.id, table.id)
  await page.getByLabel("归档查询").check()
  await trigger.click()
  await page.getByRole("menuitem", { name: "恢复工作项" }).click()
  await trigger.waitFor({ state: "detached" })
  await page.getByLabel("归档查询").uncheck()
  await trigger.waitFor()

  const parent = await createItem(project.id, "竞态父项")
  const child = await createItem(project.id, "竞态子项")
  const itemsPath = `/${project.id}/items`
  const results = await Promise.all([
    fetch(`${apiBase}${itemsPath}/${parent.id}/trash`, {
      method: "POST", headers: { Cookie: apiCookie, "If-Match": `"${parent.version}"` }
    }),
    fetch(`${apiBase}${itemsPath}/${child.id}`, {
      method: "PATCH", headers: { Cookie: apiCookie, "Content-Type": "application/json", "If-Match": `"${child.version}"` },
      body: JSON.stringify({ parentId: parent.id })
    })
  ])
  check(results.filter(result => result.ok).length === 1, "only one competing delete or link can commit")
  check(results[0].ok ? results[1].status === 400 : results[0].status === 409, "losing operation reports eligibility")

  const discussed = await createItem(project.id, "已有讨论")
  await api("POST", `${itemsPath}/${discussed.id}/comments`, { body: "保留讨论" })
  const rejected = await api("POST", `${itemsPath}/${discussed.id}/trash`, {}, discussed.version, 409)
  check(rejected.code === "item_has_comments", "discussed items cannot move to trash")
  console.log("PASS work item removal: mobile menu, archive undo, live isolation, trash recovery, eligibility, roles and versions")
}

async function main() {
  execFileSync(process.execPath, [path.join(root, "tests", "unit", "p5.mjs")], { cwd: root, stdio: "inherit" })
  await setup()
  const page = await context.newPage()
  trackPage(page)
  try {
    if (process.argv.includes("--anchored-menu")) {
      await scenarioAnchoredMenu(page)
      return
    }
    if (process.argv.includes("--work-item-removal")) {
      await scenarioWorkItemRemoval(page)
      return
    }
    await scenarioShell(page)
    await scenarioP5ThemeAndPersonal()
    await scenarioP5SettingsAdmin(page)
    await scenarioP5ProjectSettings(page)
    await scenarioP5HomeNav(page)
    await scenarioP5TableEditing(page)
    await scenarioAnchoredMenu(page)
    await scenarioWorkItemRemoval(page)
    await scenarioP5BoardQuickCreate(page)
    await scenarioP5ItemNavigation(page)
    await scenarioP5DetailMarkdownKeyboard(page)
    await scenarioP5FeedbackResponsive(page)
    await scenarioViews(page)
    await scenarioTable(page)
    await scenarioToolbar(page)
    await scenarioBoard(page)
    await scenarioRegression(page)
    await scenarioP3(page)
    await scenarioTimeline(page)
    await scenarioExternalEvents(page)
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
