function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

function inline(raw: string): string {
  let text = escapeHtml(raw)
  text = text.replace(/`([^`\n]+)`/g, "<code>$1</code>")
  text = text.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
  text = text.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_match, label: string, url: string) => {
    const decoded = url.replace(/&amp;/g, "&")
    if (!/^https?:\/\//i.test(decoded)) return label
    return `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`
  })
  return text
}

/** Render Markdown without allowing raw HTML or unsafe link protocols. */
export function renderMarkdown(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n")
  const out: string[] = []
  let paragraph: string[] = []
  let list: string[] = []
  let code: string[] | null = null

  const flushParagraph = () => {
    if (paragraph.length) {
      out.push(`<p>${paragraph.map(inline).join("<br>")}</p>`)
      paragraph = []
    }
  }
  const flushList = () => {
    if (list.length) {
      out.push(`<ul>${list.map(item => `<li>${inline(item)}</li>`).join("")}</ul>`)
      list = []
    }
  }

  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      if (code) {
        out.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`)
        code = null
      } else {
        flushParagraph(); flushList()
        code = []
      }
      continue
    }
    if (code) { code.push(line); continue }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line)
    if (heading) {
      flushParagraph(); flushList()
      const level = heading[1].length
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`)
      continue
    }
    if (/^\s*[-*]\s+/.test(line)) {
      flushParagraph()
      list.push(line.replace(/^\s*[-*]\s+/, ""))
      continue
    }
    if (!line.trim()) {
      flushParagraph(); flushList()
      continue
    }
    flushList()
    paragraph.push(line)
  }
  if (code) out.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`)
  flushParagraph(); flushList()
  return out.join("")
}
