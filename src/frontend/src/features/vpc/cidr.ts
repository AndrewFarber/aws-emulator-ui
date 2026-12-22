// IPv4 CIDR blocks for VPCs, subnets, routes and rules, checked before EC2 sees them.

/** An IPv4 CIDR block as numbers: its first address as a 32-bit number, and its prefix length. */
export type Ipv4Cidr = { base: number; prefix: number }

/** Whether text is a whole number from min to max, written without extra zeros or signs. */
function isNumberInRange(text: string, min: number, max: number): boolean {
  if (!/^\d+$/.test(text)) return false
  if (text.length > 1 && text.startsWith("0")) return false
  const value = Number(text)
  return value >= min && value <= max
}

/** An IPv4 address as a 32-bit number, or undefined when text isn't one. */
function parseIpv4(text: string): number | undefined {
  const parts = text.split(".")
  if (parts.length !== 4) return undefined
  if (!parts.every((part) => isNumberInRange(part, 0, 255))) return undefined
  let value = 0
  for (const part of parts) {
    value = value * 256 + Number(part)
  }
  return value
}

/** The netmask of a prefix length, as a 32-bit number: /24 is 255.255.255.0. */
function netmask(prefix: number): number {
  if (prefix === 0) return 0
  return (0xffffffff << (32 - prefix)) >>> 0
}

/** An IPv4 address, written as four numbers. */
function formatIpv4(value: number): string {
  const parts = [value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255]
  return parts.join(".")
}

/** Reads an IPv4 CIDR block such as 10.0.0.0/16, or undefined when text isn't one. */
export function parseCidr(text: string): Ipv4Cidr | undefined {
  const [ip, prefix, extra] = text.split("/")
  if (prefix === undefined || extra !== undefined) return undefined
  const base = parseIpv4(ip)
  if (base === undefined) return undefined
  if (!isNumberInRange(prefix, 0, 32)) return undefined
  return { base, prefix: Number(prefix) }
}

/**
 * Why text can't be a CIDR block with a prefix length from minPrefix to
 * maxPrefix, or undefined when it can. The address must be the block's first
 * one: 10.0.0.1/16 is refused, with 10.0.0.0/16 suggested.
 */
export function cidrProblem(
  text: string,
  minPrefix: number,
  maxPrefix: number,
): string | undefined {
  const cidr = parseCidr(text)
  if (!cidr) {
    return `${text} isn't an IPv4 CIDR block, such as 10.0.0.0/16.`
  }
  if (cidr.prefix < minPrefix || cidr.prefix > maxPrefix) {
    return `The prefix length must be from /${minPrefix} to /${maxPrefix}.`
  }
  const first = (cidr.base & netmask(cidr.prefix)) >>> 0
  if (first !== cidr.base) {
    return `${text} isn't the first address of its block; did you mean ${formatIpv4(first)}/${cidr.prefix}?`
  }
  return undefined
}

/** Whether the block inner lies wholly inside the block outer. */
export function isCidrInside(inner: string, outer: string): boolean {
  const a = parseCidr(inner)
  const b = parseCidr(outer)
  if (!a || !b) return false
  if (a.prefix < b.prefix) return false
  const mask = netmask(b.prefix)
  return (a.base & mask) >>> 0 === (b.base & mask) >>> 0
}
