export type Layout = { compact: boolean; wide: boolean }

export function readLayout(userId: string): Layout {
  try {
    const saved = JSON.parse(localStorage.getItem("layout:" + userId) || "{}")
    return { compact: saved.compact !== false, wide: saved.wide === true }
  } catch { return { compact: true, wide: false } }
}

export function applyLayout(layout: Layout) {
  document.documentElement.classList.toggle("compact", layout.compact)
  document.documentElement.classList.toggle("wide", layout.wide)
}
