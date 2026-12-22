import { DownloadIcon } from "lucide-react"

import { useDownloadCatalog } from "@/api/queries"
import { CallFailed } from "@/components/call-failed"
import { Button } from "@/components/ui/button"

/**
 * Offers to download the catalog of the instance's release, whose catalog is
 * assumed (ontology rule 4). The engine keeps it only when its attestation
 * verifies (rule 13); then every page uses it.
 */
export function DownloadCatalog({ release }: { release: string }) {
  const download = useDownloadCatalog()
  return (
    <div className="flex flex-col items-start gap-2">
      <Button
        variant="outline"
        disabled={download.isPending}
        onClick={() => download.mutate(release)}
      >
        <DownloadIcon data-icon="inline-start" />
        {download.isPending
          ? `Downloading the catalog for ${release}…`
          : `Download the catalog for ${release}`}
      </Button>
      {download.isError && (
        <CallFailed error={download.error}>Couldn't download the {release} catalog</CallFailed>
      )}
    </div>
  )
}
