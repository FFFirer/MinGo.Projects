function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

const KEYWORDS = new Set([
  "abstract", "as", "async", "await", "base", "bool", "break", "case", "catch", "class", "const",
  "continue", "default", "def", "do", "double", "else", "enum", "export", "extends", "false",
  "finally", "float", "for", "from", "func", "function", "if", "implements", "import", "in",
  "int", "interface", "is", "let", "long", "namespace", "new", "null", "private", "protected",
  "public", "readonly", "return", "select", "static", "string", "struct", "super", "switch",
  "this", "throw", "true", "try", "type", "typeof", "using", "var", "void", "where", "while",
  "with", "yield"
])

function highlightCode(code: string, _language: string): string {
  const pattern = /(\/\*[\s\S]*?\*\/|\/\/[^\n]*|#[^\n]*)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)/g
  let out = ""
  let last = 0
  for (const match of code.matchAll(pattern)) {
    const index = match.index ?? 0
    out += escapeHtml(code.slice(last, index))
    const [token, comment, string, number, word] = match
    if (comment) out += `<span class="tok-comment">${escapeHtml(comment)}</span>`
    else if (string) out += `<span class="tok-string">${escapeHtml(string)}</span>`
    else if (number) out += `<span class="tok-number">${escapeHtml(number)}</span>`
    else if (word) out += KEYWORDS.has(word)
      ? `<span class="tok-keyword">${escapeHtml(word)}</span>`
      : escapeHtml(word)
    else out += escapeHtml(token)
    last = index + token.length
  }
  out += escapeHtml(code.slice(last))
  return out
}

function emphasis(text: string): string {
  return text
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_\n]+)__/g, "<strong>$1</strong>")
    .replace(/~~([^~\n]+)~~/g, "<del>$1</del>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
    .replace(/(^|[^_\w])_([^_\n]+)_/g, "$1<em>$2</em>")
}

function inline(raw: string): string {
  const stash: string[] = []
  const keep = (html: string) => `\u0000${stash.push(html) - 1}\u0000`
  let text = raw.replace(/`([^`\n]+)`/g, (_match, code: string) => keep(`<code>${escapeHtml(code)}</code>`))
  text = escapeHtml(text)
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_match, label: string, url: string) => {
    const decoded = url.replace(/&amp;/g, "&")
    if (!/^https?:\/\//i.test(decoded)) return label
    return keep(`<a href="${url}" target="_blank" rel="noopener noreferrer">${emphasis(label)}</a>`)
  })
  text = emphasis(text)
  return text.replace(/\u0000(\d+)\u0000/g, (_match, index: string) => stash[Number(index)] ?? "")
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim()
  const inner = trimmed.startsWith("|") ? trimmed.slice(1) : trimmed
  const withoutEnd = inner.endsWith("|") ? inner.slice(0, -1) : inner
  return withoutEnd.split("|").map(cell => cell.trim())
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed.includes("-") || !trimmed.includes("|")) return false
  const cells = splitTableRow(trimmed)
  return cells.length > 0 && cells.every(cell => /^:?-{3,}:?$/.test(cell))
}

function renderBlocks(lines: string[]): string {
  const out: string[] = []
  let index = 0
  while (index < lines.length) {
    const line = lines[index]

    if (line.trim().startsWith("```")) {
      const language = line.trim().slice(3).trim().split(/\s+/)[0] ?? ""
      const code: string[] = []
      index++
      while (index < lines.length && !lines[index].trim().startsWith("```")) {
        code.push(lines[index])
        index++
      }
      if (index < lines.length) index++
      const langClass = language ? ` class="language-${escapeHtml(language)}"` : ""
      out.push(`<pre><code${langClass}>${highlightCode(code.join("\n"), language)}</code></pre>`)
      continue
    }

    if (!line.trim()) { index++; continue }

    const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
    if (heading) {
      const level = heading[1].length
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`)
      index++
      continue
    }

    if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      out.push("<hr>")
      index++
      continue
    }

    if (/^\s*>\s?/.test(line)) {
      const quote: string[] = []
      while (index < lines.length && /^\s*>\s?/.test(lines[index])) {
        quote.push(lines[index].replace(/^\s*>\s?/, ""))
        index++
      }
      out.push(`<blockquote>${renderBlocks(quote)}</blockquote>`)
      continue
    }

    if (line.includes("|") && index + 1 < lines.length && isTableSeparator(lines[index + 1])) {
      const header = splitTableRow(line)
      index += 2
      const rows: string[][] = []
      while (index < lines.length && lines[index].trim() && lines[index].includes("|")) {
        rows.push(splitTableRow(lines[index]))
        index++
      }
      const ths = header.map(cell => `<th>${inline(cell)}</th>`).join("")
      const trs = rows.map(row => `<tr>${header.map((_cell, column) => `<td>${inline(row[column] ?? "")}</td>`).join("")}</tr>`).join("")
      out.push(`<div class="md-table-wrap"><table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>`)
      continue
    }

    if (/^\s*[-*+]\s+\[[ xX]\]\s+/.test(line)) {
      const tasks: string[] = []
      while (index < lines.length && /^\s*[-*+]\s+\[[ xX]\]\s+/.test(lines[index])) {
        const match = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(lines[index])!
        const checked = match[1].toLowerCase() === "x" ? " checked" : ""
        tasks.push(`<li class="task-item"><input type="checkbox" disabled${checked} aria-label="只读任务项" /><span>${inline(match[2])}</span></li>`)
        index++
      }
      out.push(`<ul class="task-list">${tasks.join("")}</ul>`)
      continue
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = []
      while (index < lines.length && /^\s*[-*+]\s+/.test(lines[index]) && !/^\s*[-*+]\s+\[[ xX]\]\s+/.test(lines[index])) {
        items.push(`<li>${inline(lines[index].replace(/^\s*[-*+]\s+/, ""))}</li>`)
        index++
      }
      out.push(`<ul>${items.join("")}</ul>`)
      continue
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = []
      while (index < lines.length && /^\s*\d+[.)]\s+/.test(lines[index])) {
        items.push(`<li>${inline(lines[index].replace(/^\s*\d+[.)]\s+/, ""))}</li>`)
        index++
      }
      out.push(`<ol>${items.join("")}</ol>`)
      continue
    }

    const paragraph: string[] = []
    while (index < lines.length && lines[index].trim() &&
      !/^#{1,6}\s+/.test(lines[index]) &&
      !/^\s*>\s?/.test(lines[index]) &&
      !/^\s*[-*+]\s+/.test(lines[index]) &&
      !/^\s*\d+[.)]\s+/.test(lines[index]) &&
      !lines[index].trim().startsWith("```") &&
      !(lines[index].includes("|") && index + 1 < lines.length && isTableSeparator(lines[index + 1]))) {
      paragraph.push(lines[index])
      index++
    }
    if (paragraph.length === 0) { paragraph.push(line); index++ }
    out.push(`<p>${paragraph.map(inline).join("<br>")}</p>`)
  }
  return out.join("")
}

/** Render Markdown without allowing raw HTML or unsafe link protocols. */
export function renderMarkdown(markdown: string): string {
  const normalized = (markdown ?? "").replace(/\r\n/g, "\n")
  return renderBlocks(normalized.split("\n"))
}
