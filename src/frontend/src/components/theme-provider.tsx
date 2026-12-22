import * as React from "react"

import { type ResolvedTheme, resolveTheme, type Theme, toggledTheme } from "./theme"

/** Where the theme is remembered between runs of the app. */
const storageKey = "aws-emulator-ui.theme"
/** Where it was remembered before; read only while storageKey holds nothing. */
const oldStorageKey = "theme"
const defaultTheme: Theme = "system"

const COLOR_SCHEME_QUERY = "(prefers-color-scheme: dark)"
const THEME_VALUES: Theme[] = ["dark", "light", "system"]

function isTheme(value: string | null): value is Theme {
  if (value === null) {
    return false
  }

  return THEME_VALUES.includes(value as Theme)
}

// Storage can throw (blocked site data, some private modes); the theme then
// just isn't remembered.
function readStoredTheme(): string | null {
  try {
    return localStorage.getItem(storageKey) ?? localStorage.getItem(oldStorageKey)
  } catch {
    return null
  }
}

function storeTheme(theme: Theme) {
  try {
    localStorage.setItem(storageKey, theme)
  } catch {
    // not remembered; see readStoredTheme
  }
}

function getSystemTheme(): ResolvedTheme {
  if (window.matchMedia(COLOR_SCHEME_QUERY).matches) {
    return "dark"
  }

  return "light"
}

function disableTransitionsTemporarily() {
  const style = document.createElement("style")
  style.appendChild(
    document.createTextNode(
      "*,*::before,*::after{-webkit-transition:none!important;transition:none!important}",
    ),
  )
  document.head.appendChild(style)

  return () => {
    window.getComputedStyle(document.body)
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        style.remove()
      })
    })
  }
}

function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) {
    return false
  }

  if (target.isContentEditable) {
    return true
  }

  const editableParent = target.closest("input, textarea, select, [contenteditable='true']")
  if (editableParent) {
    return true
  }

  return false
}

type ThemeContextValue = {
  /** The theme the app shows. */
  resolvedTheme: ResolvedTheme
  /** Switches to the other theme and remembers it. */
  toggleTheme: () => void
}

const ThemeContext = React.createContext<ThemeContextValue | null>(null)

/** The theme the app shows, and a way to toggle it; only inside ThemeProvider. */
export function useTheme(): ThemeContextValue {
  const value = React.useContext(ThemeContext)
  if (value === null) {
    throw new Error("useTheme must be used inside ThemeProvider")
  }

  return value
}

/**
 * Applies the theme (the system's until one is chosen); the top bar's button
 * and the "d" key toggle it.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = React.useState<Theme>(() => {
    const storedTheme = readStoredTheme()
    if (isTheme(storedTheme)) {
      return storedTheme
    }

    return defaultTheme
  })
  const [resolvedTheme, setResolvedTheme] = React.useState<ResolvedTheme>(() =>
    resolveTheme(theme, getSystemTheme()),
  )

  const toggleTheme = React.useCallback(() => {
    setThemeState((currentTheme) => {
      const nextTheme = toggledTheme(currentTheme, getSystemTheme())
      storeTheme(nextTheme)
      return nextTheme
    })
  }, [])

  const applyTheme = React.useCallback((nextTheme: Theme) => {
    const root = document.documentElement
    const resolvedTheme = resolveTheme(nextTheme, getSystemTheme())
    setResolvedTheme(resolvedTheme)
    const restoreTransitions = disableTransitionsTemporarily()

    root.classList.remove("light", "dark")
    root.classList.add(resolvedTheme)

    restoreTransitions()
  }, [])

  React.useEffect(() => {
    applyTheme(theme)

    if (theme !== "system") {
      return undefined
    }

    const mediaQuery = window.matchMedia(COLOR_SCHEME_QUERY)
    const handleChange = () => {
      applyTheme("system")
    }

    mediaQuery.addEventListener("change", handleChange)

    return () => {
      mediaQuery.removeEventListener("change", handleChange)
    }
  }, [theme, applyTheme])

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) {
        return
      }

      if (event.metaKey || event.ctrlKey || event.altKey) {
        return
      }

      if (isEditableTarget(event.target)) {
        return
      }

      if (event.key.toLowerCase() !== "d") {
        return
      }

      toggleTheme()
    }

    window.addEventListener("keydown", handleKeyDown)

    return () => {
      window.removeEventListener("keydown", handleKeyDown)
    }
  }, [toggleTheme])

  React.useEffect(() => {
    const handleStorageChange = (event: StorageEvent) => {
      if (event.storageArea !== localStorage) {
        return
      }

      if (event.key !== storageKey) {
        return
      }

      if (isTheme(event.newValue)) {
        setThemeState(event.newValue)
        return
      }

      setThemeState(defaultTheme)
    }

    window.addEventListener("storage", handleStorageChange)

    return () => {
      window.removeEventListener("storage", handleStorageChange)
    }
  }, [])

  const value = React.useMemo(() => ({ resolvedTheme, toggleTheme }), [resolvedTheme, toggleTheme])

  return <ThemeContext value={value}>{children}</ThemeContext>
}
