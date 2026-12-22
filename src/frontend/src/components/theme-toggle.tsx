import { MoonIcon, SunIcon } from "lucide-react"

import { useTheme } from "@/components/theme-provider"
import { Button } from "@/components/ui/button"

/** The top bar's button that switches between the light and dark themes. */
export function ThemeToggle() {
  const { resolvedTheme, toggleTheme } = useTheme()
  const label = resolvedTheme === "dark" ? "Switch to light theme" : "Switch to dark theme"

  return (
    <Button variant="ghost" size="icon-sm" aria-label={label} title={label} onClick={toggleTheme}>
      {resolvedTheme === "dark" ? <SunIcon /> : <MoonIcon />}
    </Button>
  )
}
