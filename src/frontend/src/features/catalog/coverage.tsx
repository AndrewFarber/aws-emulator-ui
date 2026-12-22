import { Badge } from "@/components/ui/badge"

/**
 * Coverage is yes or no (docs/ontology.md): the app marks only what a release
 * doesn't do, and never claims more for what it does, since having code for an
 * operation doesn't make it correct.
 */
export const notImplementedText = "Not implemented"
export const notImplementedDescription = "A stub that answers 501, or not wired at all"

export const notCreatedText = "Not created"
export const notCreatedDescription =
  "CloudFormation accepts it, but this release creates nothing for it"

/** Marks an operation the release doesn't implement; nothing otherwise. */
export function NotImplementedBadge({ implemented }: { implemented: boolean }) {
  if (implemented) {
    return null
  }
  return (
    <Badge variant="destructive" title={notImplementedDescription}>
      {notImplementedText}
    </Badge>
  )
}

/** Marks a resource type the release doesn't create; nothing otherwise. */
export function NotCreatedBadge({ created }: { created: boolean }) {
  if (created) {
    return null
  }
  return (
    <Badge variant="destructive" title={notCreatedDescription}>
      {notCreatedText}
    </Badge>
  )
}

/**
 * The release an instance runs and the catalog it uses: "AWS Emulator
 * 1.0.1296", or, when its release has no catalog, which one is assumed.
 */
export function releaseText(release: string | undefined, catalog: string): string {
  if (release !== undefined && release === catalog) {
    return `AWS Emulator ${release}`
  }
  const running = release ? `AWS Emulator ${release}` : "an AWS Emulator of unknown release"
  return catalog ? `${running}; the ${catalog} catalog is assumed` : `${running}, with no catalog`
}

/** The same in short words, for menus: "1.0.1296", "1.0.1296 assumed". */
export function releaseWords(release: string | undefined, catalog: string): string | undefined {
  if (release !== undefined && release === catalog) {
    return release
  }
  return catalog ? `${catalog} assumed` : release
}
