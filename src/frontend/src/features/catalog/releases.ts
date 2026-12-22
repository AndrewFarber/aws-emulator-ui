// The releases AWS Emulator UI has catalogs for, in words. Plain functions, no
// React, so they test under plain Node.

/** "1.0.1296", "1.0.1296 and 1.0.1325", "1.0.1046, 1.0.1296 and 1.0.1325". */
export function listInWords(items: string[]): string {
  if (items.length <= 1) {
    return items.join("")
  }
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`
}

/** The Catalog page's line about which releases have catalogs. */
export function catalogsText(catalogs: string[]): string {
  if (catalogs.length === 0) {
    return "AWS Emulator UI has no catalogs."
  }
  const noun = catalogs.length === 1 ? "a catalog" : "catalogs"
  return `AWS Emulator UI has ${noun} for AWS Emulator ${listInWords(catalogs)}.`
}

/**
 * The release whose catalog the Catalog page offers to download (ontology
 * rule 4): the instance's own, when it runs a known release whose catalog is
 * assumed, and the engine can download catalogs. Undefined otherwise.
 */
export function catalogToDownload(
  release: string | undefined,
  catalog: string,
  canDownload: boolean,
): string | undefined {
  if (release === undefined || release === catalog || !canDownload) {
    return undefined
  }
  return release
}
