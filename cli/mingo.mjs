#!/usr/bin/env node
// MinGo Projects CLI. Reuses the public MCP Streamable HTTP endpoint; never accepts a token in argv.
import { readFile } from "node:fs/promises"

const TOOL_NAMES = [
  "list_projects", "discover_fields", "list_members", "query_items", "get_item",
  "create_item", "edit_item", "set_field", "move_item", "list_comments",
  "add_comment", "list_activities", "archive_item", "restore_item"
]

const VALUE_FLAGS = new Set([
  "--url", "--source", "--input", "--input-file", "--token-file", "--project", "--item",
  "--field", "--title", "--body", "--version", "--value", "--query", "--search", "--limit",
  "--cursor", "--sort-by", "--group-by", "--choice", "--after", "--before", "--parent"
])
const BOOL_FLAGS = new Set(["--json", "--archived", "--descending", "--help", "-h"])

const USAGE = `MinGo Projects CLI (MCP Streamable HTTP)

Usage:
  node cli/mingo.mjs <tool> [options]

Tools:
  ${TOOL_NAMES.join(", ")}

Common options:
  --url <url>             Server base URL or /mcp URL (default: MINGO_URL or http://127.0.0.1:5088)
  --json                  Print the tool response envelope as JSON
  --source <label>        Declared client source recorded in audit (default: mingo-cli)
  --input <json>          Complete tool arguments as a JSON object ("-" reads stdin)
  --input-file <path>     Complete tool arguments from a JSON file
  --token-file <path>     Read the tool token from a file
  --help                  Show this help

Token input:
  Prefer the hidden interactive prompt in a terminal, or pipe the token on stdin, or set
  MINGO_TOKEN for automation. Tokens are never accepted as command-line arguments.

Common tool options:
  --project <id> --item <id> --field <id> --version <n>
  --title <text> --body <text> --value <json-or-text>
  --query <json> [--search <text>] [--archived] [--limit <n>] [--cursor <text>]
  [--sort-by <id>] [--descending] [--group-by <id>]
  --choice <id|null> --after <id> --before <id> --parent <id|null>

Examples:
  node cli/mingo.mjs list_projects --json
  node cli/mingo.mjs discover_fields --project <id> --json
  node cli/mingo.mjs query_items --project <id> --query '{"search":"Spec"}' --json
  node cli/mingo.mjs create_item --project <id> --title "Spec" --body "Details" --json
  node cli/mingo.mjs edit_item --project <id> --item <id> --version 1 --title "Renamed" --json
  node cli/mingo.mjs set_field --project <id> --item <id> --field <id> --version 2 --value '["<userId>"]' --json
  node cli/mingo.mjs move_item --project <id> --item <id> --field <id> --version 3 --choice <choiceId> --json
  node cli/mingo.mjs add_comment --project <id> --item <id> --body "Delivered: https://example.org" --json
  node cli/mingo.mjs archive_item --project <id> --item <id> --version 4 --json
`

class CliError extends Error {
  constructor(code, message, exitCode = 1, recovery = "correct_input") {
    super(message)
    this.code = code
    this.exitCode = exitCode
    this.recovery = recovery
  }
}

function parseArgs(argv) {
  const flags = new Map()
  const bools = new Set()
  let command = null
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === "-h") { bools.add("--help"); continue }
    if (!arg.startsWith("-")) {
      if (command == null) command = arg
      else throw new CliError("usage_error", `Unexpected argument: ${arg}`, 2)
      continue
    }
    const eq = arg.indexOf("=")
    const name = eq >= 0 ? arg.slice(0, eq) : arg
    if (BOOL_FLAGS.has(name)) {
      if (eq >= 0) throw new CliError("usage_error", `Flag ${name} does not take a value`, 2)
      bools.add(name)
      continue
    }
    if (!VALUE_FLAGS.has(name)) throw new CliError("usage_error", `Unknown option: ${name}`, 2)
    let value
    if (eq >= 0) value = arg.slice(eq + 1)
    else {
      if (i + 1 >= argv.length) throw new CliError("usage_error", `Missing value for ${name}`, 2)
      value = argv[++i]
    }
    flags.set(name, value)
  }
  return { command, flags, bools }
}

async function readHidden(prompt) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin
    const stderr = process.stderr
    stderr.write(prompt)
    stdin.setRawMode(true)
    stdin.resume()
    stdin.setEncoding("utf8")
    let value = ""
    const cleanup = () => {
      stdin.off("data", onData)
      if (stdin.isTTY) stdin.setRawMode(false)
      stdin.pause()
    }
    const onData = chunk => {
      for (const ch of chunk) {
        if (ch === "\u0003") {
          cleanup()
          stderr.write("\n")
          reject(new CliError("cancelled", "Input cancelled", 130, "provide_valid_token"))
          return
        }
        if (ch === "\r" || ch === "\n") {
          cleanup()
          stderr.write("\n")
          resolve(value.trim())
          return
        }
        if (ch === "\u007f" || ch === "\b") {
          value = value.slice(0, -1)
          continue
        }
        if (ch < " ") continue
        value += ch
      }
    }
    stdin.on("data", onData)
  })
}

async function readStdinAll() {
  const chunks = []
  for await (const chunk of process.stdin) chunks.push(chunk)
  return Buffer.concat(chunks).toString("utf8")
}

async function readToken(flags, inputFromStdin) {
  const tokenFile = flags.get("--token-file")
  if (tokenFile) {
    try {
      const value = (await readFile(tokenFile, "utf8")).trim()
      if (!value) throw new Error("empty")
      return value
    } catch {
      throw new CliError("token_unavailable", "Unable to read token file", 2, "provide_valid_token")
    }
  }
  const env = (process.env.MINGO_TOKEN ?? "").trim()
  if (env) return env
  if (!process.stdin.isTTY) {
    if (inputFromStdin) {
      throw new CliError("token_unavailable",
        "Token required: set MINGO_TOKEN or --token-file when --input reads stdin", 2, "provide_valid_token")
    }
    const text = await readStdinAll()
    const value = text.split(/\r?\n/, 1)[0].trim()
    if (!value) throw new CliError("token_unavailable", "Empty token on stdin", 2, "provide_valid_token")
    return value
  }
  const value = (await readHidden("Mingo tool token: ")).trim()
  if (!value) throw new CliError("token_unavailable", "Empty tool token", 2, "provide_valid_token")
  return value
}

function parseJson(text, label) {
  try {
    return JSON.parse(text)
  } catch {
    throw new CliError("invalid_input", `Invalid JSON for ${label}`, 2)
  }
}

function parseIntStrict(value, label) {
  if (!/^-?\d+$/.test(value)) throw new CliError("invalid_input", `${label} must be an integer`, 2)
  const n = Number(value)
  if (!Number.isSafeInteger(n)) throw new CliError("invalid_input", `${label} is out of range`, 2)
  return n
}

function parseLooseValue(text) {
  try { return JSON.parse(text) } catch { return text }
}

function requireFlag(flags, name) {
  if (!flags.has(name)) throw new CliError("usage_error", `Missing required option ${name}`, 2)
  return flags.get(name)
}

function buildArguments(command, flags) {
  const args = {}
  const put = (name, value) => { if (value !== undefined) args[name] = value }
  if (command === "list_projects") return args
  put("projectId", flags.get("--project"))
  switch (command) {
    case "discover_fields":
    case "list_members":
      requireFlag(flags, "--project")
      break
    case "query_items": {
      requireFlag(flags, "--project")
      let query = {}
      if (flags.has("--query")) query = parseJson(flags.get("--query"), "--query")
      if (!query || typeof query !== "object" || Array.isArray(query))
        throw new CliError("invalid_input", "--query must be a JSON object", 2)
      if (flags.has("--search")) query.search = flags.get("--search")
      if (flags.has("--archived")) query.archived = true
      if (flags.has("--limit")) query.limit = parseIntStrict(flags.get("--limit"), "--limit")
      if (flags.has("--cursor")) query.cursor = flags.get("--cursor")
      if (flags.has("--sort-by")) query.sortBy = flags.get("--sort-by")
      if (flags.has("--descending")) query.descending = true
      if (flags.has("--group-by")) query.groupBy = flags.get("--group-by")
      args.query = query
      break
    }
    case "get_item":
    case "list_comments":
    case "list_activities":
      requireFlag(flags, "--project")
      requireFlag(flags, "--item")
      args.itemId = flags.get("--item")
      break
    case "create_item":
      requireFlag(flags, "--project")
      requireFlag(flags, "--title")
      args.title = flags.get("--title")
      if (flags.has("--body")) args.body = flags.get("--body")
      break
    case "edit_item":
      requireFlag(flags, "--project")
      requireFlag(flags, "--item")
      requireFlag(flags, "--version")
      args.itemId = flags.get("--item")
      args.version = parseIntStrict(flags.get("--version"), "--version")
      if (flags.has("--title")) args.title = flags.get("--title")
      if (flags.has("--body")) args.body = flags.get("--body")
      if (flags.has("--parent")) {
        const raw = flags.get("--parent")
        args.parentId = raw === "null" ? null : raw
      }
      break
    case "set_field":
      requireFlag(flags, "--project")
      requireFlag(flags, "--item")
      requireFlag(flags, "--field")
      requireFlag(flags, "--version")
      requireFlag(flags, "--value")
      args.itemId = flags.get("--item")
      args.fieldId = flags.get("--field")
      args.version = parseIntStrict(flags.get("--version"), "--version")
      args.value = parseLooseValue(flags.get("--value"))
      break
    case "move_item":
      requireFlag(flags, "--project")
      requireFlag(flags, "--item")
      requireFlag(flags, "--field")
      requireFlag(flags, "--version")
      args.itemId = flags.get("--item")
      args.fieldId = flags.get("--field")
      args.version = parseIntStrict(flags.get("--version"), "--version")
      if (flags.has("--choice")) {
        const raw = flags.get("--choice")
        args.choiceId = raw === "null" ? null : raw
      }
      if (flags.has("--after")) args.afterId = flags.get("--after")
      if (flags.has("--before")) args.beforeId = flags.get("--before")
      break
    case "add_comment":
      requireFlag(flags, "--project")
      requireFlag(flags, "--item")
      requireFlag(flags, "--body")
      args.itemId = flags.get("--item")
      args.body = flags.get("--body")
      break
    case "archive_item":
    case "restore_item":
      requireFlag(flags, "--project")
      requireFlag(flags, "--item")
      requireFlag(flags, "--version")
      args.itemId = flags.get("--item")
      args.version = parseIntStrict(flags.get("--version"), "--version")
      break
    default:
      throw new CliError("unknown_tool", `Unknown tool: ${command}`, 2)
  }
  return args
}

function isLoopbackHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "")
  if (host === "localhost" || host === "::1") return true
  const parts = host.split(".")
  return parts.length === 4 && parts[0] === "127" &&
    parts.every(part => /^\d{1,3}$/.test(part) && Number(part) <= 255)
}

function endpointFrom(urlText) {
  let url
  try { url = new URL(urlText) } catch { throw new CliError("usage_error", "Invalid --url", 2) }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLoopbackHost(url.hostname))) {
    throw new CliError("usage_error", "URL must use HTTPS except for loopback development HTTP", 2)
  }
  if (!url.pathname || url.pathname === "/") url.pathname = "/mcp"
  return url
}

function parseSseForId(text, wantedId) {
  let events = []
  for (const block of text.split(/\r?\n\r?\n/)) {
    const data = block.split(/\r?\n/).filter(line => line.startsWith("data:"))
      .map(line => line.slice(5).trimStart()).join("\n")
    if (!data) continue
    let message
    try { message = JSON.parse(data) } catch { continue }
    if (message && message.id === wantedId) return message
    events.push(message)
  }
  return events.find(m => m && m.id === wantedId) ?? null
}

async function postRpc(endpoint, token, source, body, protocolVersion) {
  const headers = {
    "Authorization": `Bearer ${token}`,
    "Content-Type": "application/json",
    "Accept": "application/json, text/event-stream",
    "X-Mingo-Source": source
  }
  if (protocolVersion) headers["MCP-Protocol-Version"] = protocolVersion
  let response
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      redirect: "manual",
      signal: AbortSignal.timeout(15000)
    })
  } catch {
    throw new CliError("network_error", "Unable to reach the MCP endpoint", 1, "check_url")
  }
  if ((response.status >= 300 && response.status < 400) || response.type === "opaqueredirect") {
    throw new CliError("network_error", "MCP endpoint redirects are not allowed", 1, "check_url")
  }
  const contentType = response.headers.get("content-type") ?? ""
  const text = await response.text()
  if (!response.ok) {
    let code = response.status === 401 ? "unauthorized" : `http_${response.status}`
    try {
      const parsed = JSON.parse(text)
      if (parsed && typeof parsed.code === "string") code = parsed.code
      else if (parsed?.error?.data?.code) code = parsed.error.data.code
    } catch { /* non-JSON error body */ }
    throw new CliError(code, `MCP endpoint rejected the request (${response.status})`, 1, "provide_valid_token")
  }
  if (response.status === 202 || text.trim() === "") return null
  if (contentType.includes("text/event-stream")) {
    if (body.id === undefined) return null
    const message = parseSseForId(text, body.id)
    if (!message) throw new CliError("invalid_response", "No JSON-RPC response in SSE stream", 1)
    return message
  }
  let message
  try { message = JSON.parse(text) } catch {
    throw new CliError("invalid_response", "MCP endpoint returned invalid JSON", 1)
  }
  return message
}

function rpcError(response) {
  const error = response?.error
  const code = error?.data?.code ?? (error?.code === -32601 ? "method_not_found"
    : error?.code === -32602 ? "invalid_input" : "rpc_error")
  return new CliError(code, error?.message ?? "MCP request failed", 1)
}

async function callMcp(endpoint, token, source, tool, args) {
  let id = 1
  const init = await postRpc(endpoint, token, source, {
    jsonrpc: "2.0", id: id++, method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "mingo-cli", version: "1.0.0" } }
  })
  if (!init) throw new CliError("invalid_response", "Missing initialize response", 1)
  if (init.error) throw rpcError(init)
  const protocolVersion = init.result?.protocolVersion ?? "2025-06-18"
  await postRpc(endpoint, token, source, { jsonrpc: "2.0", method: "notifications/initialized" }, protocolVersion)
  const response = await postRpc(endpoint, token, source, {
    jsonrpc: "2.0", id: id++, method: "tools/call", params: { name: tool, arguments: args }
  }, protocolVersion)
  if (!response) throw new CliError("invalid_response", "Missing tools/call response", 1)
  if (response.error) {
    if (tool === "unknown_tool") throw new CliError("unknown_tool", response.error.message ?? "Unknown tool", 1)
    throw rpcError(response)
  }
  const result = response.result ?? {}
  const text = Array.isArray(result.content)
    ? result.content.find(item => item?.type === "text")?.text
    : undefined
  let envelope = result.structuredContent
  if (!envelope && typeof text === "string") {
    try { envelope = JSON.parse(text) } catch { /* fall through */ }
  }
  if (!envelope || typeof envelope !== "object") {
    envelope = { result: result.structuredContent ?? null, error: result.isError
      ? { code: "invalid_response", recovery: "correct_input", path: null } : null }
  }
  return { envelope, isError: Boolean(result.isError) || Boolean(envelope.error) }
}

async function main() {
  const { command, flags, bools } = parseArgs(process.argv.slice(2))
  if (bools.has("--help") || !command) {
    process.stdout.write(USAGE)
    return 0
  }
  if (!TOOL_NAMES.includes(command)) {
    throw new CliError("unknown_tool", `Unknown tool: ${command}`, 2)
  }
  const source = flags.get("--source") ?? process.env.MINGO_SOURCE ?? "mingo-cli"
  const urlText = flags.get("--url") ?? process.env.MINGO_URL ?? "http://127.0.0.1:5088"
  const endpoint = endpointFrom(urlText)
  let args
  if (flags.has("--input-file")) {
    try {
      args = parseJson(await readFile(flags.get("--input-file"), "utf8"), "--input-file")
    } catch (error) {
      if (error instanceof CliError) throw error
      throw new CliError("input_unavailable", "Unable to read input file", 2)
    }
  } else if (flags.has("--input")) {
    const raw = flags.get("--input")
    args = raw === "-" ? parseJson(await readStdinAll(), "--input") : parseJson(raw, "--input")
  } else {
    args = buildArguments(command, flags)
  }
  if (!args || typeof args !== "object" || Array.isArray(args))
    throw new CliError("invalid_input", "Tool arguments must be a JSON object", 2)

  const inputFromStdin = flags.get("--input") === "-"
  const token = await readToken(flags, inputFromStdin)
  if (inputFromStdin) {
    // Token was supplied via env or token-file; stdin was already consumed for JSON input.
  }
  const { envelope } = await callMcp(endpoint, token, source, command, args)
  if (bools.has("--json")) {
    process.stdout.write(JSON.stringify(envelope, null, 2) + "\n")
  } else if (envelope.error) {
    process.stderr.write(`error [${envelope.error.code}]: ${envelope.error.recovery ?? ""}\n`)
  } else {
    process.stdout.write(JSON.stringify(envelope.result, null, 2) + "\n")
  }
  return envelope.error ? 1 : 0
}

main().then(code => {
  process.exitCode = code
}).catch(error => {
  if (error instanceof CliError) {
    const envelope = { result: null, error: { code: error.code, recovery: error.recovery, path: null } }
    if (process.argv.includes("--json")) process.stdout.write(JSON.stringify(envelope, null, 2) + "\n")
    else process.stderr.write(`error [${error.code}]: ${error.message}\n`)
    process.exitCode = error.exitCode
  } else {
    const envelope = { result: null, error: { code: "cli_error", recovery: "correct_input", path: null } }
    if (process.argv.includes("--json")) process.stdout.write(JSON.stringify(envelope, null, 2) + "\n")
    else process.stderr.write(`error [cli_error]: ${error?.message ?? "Unknown error"}\n`)
    process.exitCode = 1
  }
})
