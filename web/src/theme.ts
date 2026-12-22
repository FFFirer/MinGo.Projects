export type ThemePreference = "light" | "dark" | "system"
export type ResolvedTheme = "light" | "dark"

const PREFIX = "theme:"
let activePreference: ThemePreference = "system"
let mediaBound = false

export function readThemePreference(userId?: string | null): ThemePreference {
  if (!userId) return "system"
  try {
    const raw = localStorage.getItem(PREFIX + userId)
    return raw === "light" || raw === "dark" || raw === "system" ? raw : "system"
  } catch { return "system" }
}

export function writeThemePreference(userId: string | null | undefined, preference: ThemePreference): boolean {
  if (!userId) return false
  try {
    localStorage.setItem(PREFIX + userId, preference)
    return true
  } catch { return false }
}

export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  if (preference !== "system") return preference
  try {
    return typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches
      ? "dark" : "light"
  } catch { return "light" }
}

function applyResolved(preference: ThemePreference) {
  if (typeof document === "undefined") return
  const resolved = resolveTheme(preference)
  document.documentElement.dataset.theme = resolved
  document.documentElement.dataset.themePreference = preference
  document.documentElement.style.colorScheme = resolved
}

function bindSystemWatcher() {
  if (mediaBound || typeof window === "undefined" || !window.matchMedia) return
  mediaBound = true
  try {
    const media = window.matchMedia("(prefers-color-scheme: dark)")
    media.addEventListener?.("change", () => {
      if (activePreference === "system") applyResolved("system")
    })
  } catch { /* older browsers simply keep the resolved palette */ }
}

export function applyThemePreference(preference: ThemePreference) {
  activePreference = preference
  bindSystemWatcher()
  applyResolved(preference)
}
