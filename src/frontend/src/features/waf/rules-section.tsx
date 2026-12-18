import type { WafWebAcl } from "@/api/waf/client"
import { useDeleteWafRule } from "@/api/waf/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { wafErrorMessage } from "./errors"
import { RuleDialog } from "./rule-dialog"
import { actionLabel, describeStatement } from "./rules"

/** A web ACL's rules in the order they run, with add, edit and delete. */
export function RulesSection({ instance, acl }: { instance: string; acl: WafWebAcl }) {
  const remove = useDeleteWafRule(instance, acl)

  /** Deletes a rule; a lost lock is put in words the toast can show. */
  async function deleteRule(name: string) {
    try {
      await remove.mutateAsync(name)
    } catch (err) {
      throw new Error(wafErrorMessage(err))
    }
  }

  return (
    <section aria-labelledby="rules-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="rules-title" className="font-heading font-medium">
            Rules
          </h2>
          <p className="text-sm text-muted-foreground">
            Run from the lowest priority up. A request no rule allows or blocks gets the default
            action: {acl.defaultAction}.
          </p>
        </div>
        <RuleDialog instance={instance} acl={acl} />
      </div>
      {acl.rules.length === 0 ? (
        <p className="rounded-lg border p-4 text-sm text-muted-foreground">
          No rules yet, so the default action decides every request.
        </p>
      ) : (
        <Table aria-label="Rules">
          <TableHeader>
            <TableRow>
              <TableHead className="text-right">Priority</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Statement</TableHead>
              <TableHead className="w-20">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {acl.rules.map((rule) => (
              <TableRow key={rule.name}>
                <TableCell className="text-right tabular-nums">{rule.priority}</TableCell>
                <TableCell>{rule.name}</TableCell>
                <TableCell>
                  <Badge variant="outline">{actionLabel(rule.raw)}</Badge>
                </TableCell>
                <TableCell className="whitespace-normal break-words">
                  {describeStatement(rule.raw.Statement)}
                </TableCell>
                <TableCell>
                  <span className="flex items-center gap-1">
                    <RuleDialog instance={instance} acl={acl} rule={rule} />
                    <ConfirmDelete
                      what={`rule ${rule.name}`}
                      description="Requests it matched go on to the next rule. This can't be undone."
                      onConfirm={() => deleteRule(rule.name)}
                    />
                  </span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  )
}
