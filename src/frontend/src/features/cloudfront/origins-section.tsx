import type { DistributionDetails } from "@/api/cloudfront/client"
import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"

/** A distribution's origins: where it fetches what viewers ask for. */
export function OriginsSection({ distribution }: { distribution: DistributionDetails }) {
  return (
    <section aria-labelledby="origins-title" className="flex flex-col gap-3">
      <h2 id="origins-title" className="font-heading font-medium">
        Origins
      </h2>
      <Table aria-label="Origins">
        <TableHeader>
          <TableRow>
            <TableHead>Origin ID</TableHead>
            <TableHead>Domain name</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Path</TableHead>
            <TableHead>Origin access control</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {distribution.origins.map((origin) => (
            <TableRow key={origin.id}>
              <TableCell className="font-mono text-xs">{origin.id}</TableCell>
              <TableCell className="font-mono text-xs break-all">{origin.domainName}</TableCell>
              <TableCell>
                <Badge variant="outline">{origin.type}</Badge>
              </TableCell>
              <TableCell className="font-mono text-xs">{origin.path || "—"}</TableCell>
              <TableCell className="font-mono text-xs">
                {origin.originAccessControlId ?? "None"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  )
}
