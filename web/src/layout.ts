export type Layout = { compact: boolean }

export function readLayout(userId?: string | null): Layout {
  if (!userId) return { compact: true }
  try {
    const saved = JSON.parse(localStorage.getItem("layout:" + userId) || "{}")
    return { compact: saved.compact !== false }
  } catch { return { compact: true } }
}

export function writeLayout(userId: string | null | undefined, layout: Layout): boolean {
  if (!userId) return false
  try {
    localStorage.setItem("layout:" + userId, JSON.stringify({ compact: layout.compact }))
    return true
  } catch { return false }
}

export function applyLayout(layout: Layout) {
  document.documentElement.classList.toggle("compact", layout.compact)
  document.documentElement.classList.remove("wide")
}
