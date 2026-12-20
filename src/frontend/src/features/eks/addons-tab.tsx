import type { Addon, Cluster } from "@/api/eks/map"
import { useAddons, useAddonVersions } from "@/api/eks/queries"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { errorMessage } from "@/lib/format"

/** Installed add-ons, each with the versions that fit the cluster's Kubernetes version. */
export function AddonsTab({ instance, cluster }: { instance: string; cluster: Cluster }) {
  const addons = useAddons(instance, cluster.name)
  if (addons.isPending) return <Skeleton className="h-24" />
  if (addons.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t read the add-ons</AlertTitle>
        <AlertDescription>{errorMessage(addons.error)}</AlertDescription>
      </Alert>
    )
  }
  if (addons.data.length === 0)
    return <p className="text-sm text-muted-foreground">No add-ons installed.</p>
  return (
    <Table aria-label="Add-ons">
      <TableHeader>
        <TableRow>
          <TableHead>Add-on</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Installed</TableHead>
          <TableHead>For Kubernetes {cluster.version}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {addons.data.map((a) => (
          <AddonRow key={a.name} instance={instance} cluster={cluster} addon={a} />
        ))}
      </TableBody>
    </Table>
  )
}

function AddonRow({
  instance,
  cluster,
  addon,
}: {
  instance: string
  cluster: Cluster
  addon: Addon
}) {
  const versions = useAddonVersions(instance, addon.name, cluster.version)
  const fits = versions.data?.versions.some((v) => v.version === addon.version)
  const preferred = versions.data?.versions.find((v) => v.isDefault)
  return (
    <TableRow>
      <TableCell className="font-medium">{addon.name}</TableCell>
      <TableCell>
        <Badge variant={addon.status === "ACTIVE" ? "secondary" : "outline"}>{addon.status}</Badge>
        {addon.issues.map((i) => (
          <p key={i} className="text-xs text-destructive">
            {i}
          </p>
        ))}
      </TableCell>
      <TableCell className="font-mono text-xs">
        {addon.version}
        {versions.data && !fits && (
          <Badge variant="destructive" className="ml-2">
            not for {cluster.version}
          </Badge>
        )}
      </TableCell>
      <TableCell className="text-sm">
        {versions.isPending
          ? "…"
          : versions.data?.versions.length
            ? `${versions.data.versions.length} versions${preferred ? `; default ${preferred.version}` : ""}`
            : "none published"}
      </TableCell>
    </TableRow>
  )
}
