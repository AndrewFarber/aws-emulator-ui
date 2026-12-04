import { createAgent } from "@ui-sdk/react/agent"

// The UI SDK agent bridge: an agent can read the page's ui-sdk components
// (snapshot, query) and call their actions (act) without driving a browser.
// See node_modules/@ui-sdk/react/docs/agents.md.
//
// There is no `allow` callback, so a step on anything marked
// `data-agent-confirm` (every delete) fails and is left for the person to do.
// Add `allow` only together with a confirmation UI that reads `step.confirm`.
//
// Import this before rendering, so the bridge sees components as they mount.
const agent = createAgent()

if (import.meta.env.DEV) {
  // For trying it in the browser console: `agent.snapshot()`.
  Object.assign(window, { agent })
}

export { agent }
