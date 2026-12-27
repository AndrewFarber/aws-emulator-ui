// SES's test sends and templates as the console handles them: the mailbox
// simulator's addresses, address lists, template data, and the parts of a
// rendered message. Plain functions, no React, so `just test-frontend` tests them
// under plain Node.

/** SES's mailbox simulator: addresses that act out a delivery's outcomes. */
export const simulatorScenarios = [
  { address: "success@simulator.amazonses.com", label: "Delivered" },
  { address: "bounce@simulator.amazonses.com", label: "Bounces" },
  { address: "ooto@simulator.amazonses.com", label: "Out of office reply" },
  { address: "complaint@simulator.amazonses.com", label: "Marked as spam" },
  { address: "suppressionlist@simulator.amazonses.com", label: "On the suppression list" },
] as const

/** The addresses in a comma- or space-separated list, without blanks. */
export function splitAddresses(text: string): string[] {
  return text
    .split(/[\s,]+/)
    .map((address) => address.trim())
    .filter((address) => address !== "")
}

/** Why template data can't be sent, or undefined: SES wants a JSON object. */
export function templateDataProblem(text: string): string | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return "Not valid JSON."
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return 'Template data is a JSON object, as {"name": "Ana"}.'
  }
  return undefined
}

/** The {{variables}} a template's parts use, each once, in order. */
export function templateVariables(...parts: string[]): string[] {
  const names: string[] = []
  for (const part of parts) {
    for (const match of part.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)) {
      if (!names.includes(match[1])) names.push(match[1])
    }
  }
  return names
}

/** Sample data for a template: each variable with a placeholder value. */
export function sampleTemplateData(variables: string[]): string {
  const data = Object.fromEntries(variables.map((name) => [name, `sample ${name}`]))
  return JSON.stringify(data, null, 2)
}

/** A rendered message's headers and body, split at the first blank line. */
export function renderedParts(mime: string): { headers: string; body: string } {
  const normalized = mime.replace(/\r\n/g, "\n")
  const split = normalized.indexOf("\n\n")
  if (split < 0) return { headers: normalized, body: "" }
  return { headers: normalized.slice(0, split), body: normalized.slice(split + 2) }
}
