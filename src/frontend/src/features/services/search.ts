// Finding a service by name or ID, as Choose services and the catalog do. Plain
// functions, no React, so `just test-frontend` tests them under plain Node.

import type { ServiceSummary } from "@/api/types"

/** Whether a service's name or ID contains the search text, ignoring case. */
export function matchesSearch(service: ServiceSummary, search: string): boolean {
  const text = search.trim().toLowerCase()
  return service.name.toLowerCase().includes(text) || service.service.includes(text)
}
