import { useStartedSessions } from "@/api/sts/queries"
import type { RegionParams } from "@/api/types"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { formatDate } from "@/lib/format"

/** The role sessions started from this page while the app runs, without their credentials. */
export function StartedSessions({ where }: { where: RegionParams }) {
  const sessions = useStartedSessions(where)
  const rows = sessions.data ?? []
  if (rows.length === 0) return null

  return (
    <section aria-labelledby="started-title" className="flex flex-col gap-3">
      <h2 id="started-title" className="font-heading font-medium">
        Sessions started
      </h2>
      <Table aria-labelledby="started-title">
        <TableHeader>
          <TableRow>
            <TableHead>Role</TableHead>
            <TableHead>Session name</TableHead>
            <TableHead>Assumed-role ARN</TableHead>
            <TableHead>Expires</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((session) => (
            <TableRow key={`${session.arn} ${session.expiration}`}>
              <TableCell>{session.role}</TableCell>
              <TableCell className="font-mono text-xs">{session.sessionName}</TableCell>
              <TableCell className="font-mono text-xs break-all">{session.arn}</TableCell>
              <TableCell>{session.expiration ? formatDate(session.expiration) : "—"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-xs text-muted-foreground">
        Only while the app runs, and without their credentials: assume the role again for new ones.
        A session stays valid until it expires, even after its role is deleted.
      </p>
    </section>
  )
}
