import type { StackOutput, StackParameter } from "@/api/cloudformation/client"
import { CopyButton } from "@/components/copy-button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"

/** The outputs a stack publishes. */
export function StackOutputs({ outputs }: { outputs: StackOutput[] }) {
  if (outputs.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyTitle>No outputs</EmptyTitle>
          <EmptyDescription>
            The template declares none, or the stack hasn't finished creating them.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Key</TableHead>
          <TableHead>Value</TableHead>
          <TableHead>Description</TableHead>
          <TableHead>Export name</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {outputs.map((o) => (
          <TableRow key={o.key}>
            <TableCell>{o.key}</TableCell>
            <TableCell className="font-mono text-xs break-all whitespace-normal">
              {o.value || "—"}
              {o.value && <CopyButton text={o.value} what={`value of ${o.key}`} />}
            </TableCell>
            <TableCell className="text-muted-foreground">{o.description ?? "—"}</TableCell>
            <TableCell className="font-mono text-xs">{o.exportName ?? "—"}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** The parameter values a stack was given. */
export function StackParameters({ parameters }: { parameters: StackParameter[] }) {
  if (parameters.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyTitle>No parameters</EmptyTitle>
          <EmptyDescription>The template declares none.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Key</TableHead>
          <TableHead>Value</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {parameters.map((p) => (
          <TableRow key={p.key}>
            <TableCell>{p.key}</TableCell>
            <TableCell className="font-mono text-xs break-all whitespace-normal">
              {p.value}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
