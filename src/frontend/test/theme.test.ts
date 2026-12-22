// Which theme the app shows, and which one toggling switches to.

import assert from "node:assert/strict"
import { test } from "node:test"

import { resolveTheme, toggledTheme } from "../src/components/theme.ts"

test("a chosen theme is shown as is, and system shows the system's", () => {
  assert.equal(resolveTheme("dark", "light"), "dark")
  assert.equal(resolveTheme("light", "dark"), "light")
  assert.equal(resolveTheme("system", "dark"), "dark")
  assert.equal(resolveTheme("system", "light"), "light")
})

test("toggling switches to the opposite of the theme shown", () => {
  assert.equal(toggledTheme("dark", "dark"), "light")
  assert.equal(toggledTheme("light", "light"), "dark")
  assert.equal(toggledTheme("system", "dark"), "light")
  assert.equal(toggledTheme("system", "light"), "dark")
})
