// IP set addresses: CIDR blocks typed one per line, checked before WAF sees them.

import type { WafIpVersion } from "@/api/waf/client"

/** The addresses typed one per line, without blank lines. */
export function parseAddresses(text: string): string[] {
  const lines = text.split("\n").map((line) => line.trim())
  return lines.filter((line) => line !== "")
}

/** Whether text is a whole number from min to max, written without extra zeros or signs. */
function isNumberInRange(text: string, min: number, max: number): boolean {
  if (!/^\d+$/.test(text)) return false
  if (text.length > 1 && text.startsWith("0")) return false
  const value = Number(text)
  return value >= min && value <= max
}

/** Whether text is an IPv4 address: four numbers from 0 to 255. */
function isIpv4(text: string): boolean {
  const parts = text.split(".")
  return parts.length === 4 && parts.every((part) => isNumberInRange(part, 0, 255))
}

/** Whether text is one group of an IPv6 address: one to four hex digits. */
function isHexGroup(text: string): boolean {
  return /^[0-9a-fA-F]{1,4}$/.test(text)
}

/** Whether text is an IPv6 address: eight groups, or fewer with one "::" for the rest. */
function isIpv6(text: string): boolean {
  const halves = text.split("::")
  if (halves.length > 2) return false
  const groups = halves.map((half) => (half === "" ? [] : half.split(":")))
  const all = groups.flat()
  if (!all.every(isHexGroup)) return false
  const compressed = halves.length === 2
  return compressed ? all.length < 8 : all.length === 8
}

/** Why an address can't go in an IP set of this version, or undefined when it can. */
export function addressProblem(address: string, version: WafIpVersion): string | undefined {
  const [ip, prefix, extra] = address.split("/")
  const ipv4 = version === "IPV4"
  const example = ipv4 ? "192.0.2.0/24" : "2001:db8::/32"
  if (prefix === undefined || extra !== undefined) {
    return `${address} isn't a CIDR block, such as ${example}.`
  }
  const validIp = ipv4 ? isIpv4(ip) : isIpv6(ip)
  if (!validIp) {
    return `${address} isn't an ${ipv4 ? "IPv4" : "IPv6"} CIDR block, such as ${example}.`
  }
  const maxPrefix = ipv4 ? 32 : 128
  // WAF takes every prefix length but /0.
  if (!isNumberInRange(prefix, 1, maxPrefix)) {
    return `${address} needs a prefix length from 1 to ${maxPrefix}.`
  }
  return undefined
}

/** The problems with a list of addresses, one per bad address. */
export function addressProblems(addresses: string[], version: WafIpVersion): string[] {
  const problems: string[] = []
  for (const address of addresses) {
    const problem = addressProblem(address, version)
    if (problem) problems.push(problem)
  }
  return problems
}
