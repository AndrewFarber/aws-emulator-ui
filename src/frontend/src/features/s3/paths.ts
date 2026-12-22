/** The last segment of a key or prefix, for display under its parent. */
export function baseName(keyOrPrefix: string, parent: string): string {
  return keyOrPrefix.slice(parent.length)
}

/**
 * Breadcrumb steps for a prefix:
 * "a/b/" -> [{ label: "a", prefix: "a/" }, { label: "b", prefix: "a/b/" }].
 */
export function prefixSteps(prefix: string): Array<{ label: string; prefix: string }> {
  const steps: Array<{ label: string; prefix: string }> = []
  let acc = ""
  for (const part of prefix.split("/").slice(0, -1)) {
    acc += `${part}/`
    steps.push({ label: part, prefix: acc })
  }
  return steps
}
