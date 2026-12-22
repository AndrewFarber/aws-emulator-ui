/** A theme the person can choose: one of the two, or whatever the system uses. */
export type Theme = "dark" | "light" | "system"
/** The theme the app shows: "system" resolved to the system's. */
export type ResolvedTheme = "dark" | "light"

/** The theme toggling switches to: the opposite of the one the app shows. */
export function toggledTheme(theme: Theme, systemTheme: ResolvedTheme): ResolvedTheme {
  const shown = resolveTheme(theme, systemTheme)
  if (shown === "dark") {
    return "light"
  }

  return "dark"
}

/** The theme the app shows for a chosen theme. */
export function resolveTheme(theme: Theme, systemTheme: ResolvedTheme): ResolvedTheme {
  if (theme === "system") {
    return systemTheme
  }

  return theme
}
