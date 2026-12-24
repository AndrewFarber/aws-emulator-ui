import { ArrowDownIcon, ArrowUpIcon, BracesIcon } from "lucide-react"
import { useState } from "react"
import type { RegionParams } from "@/api/types"

import type { WafRule, WafWebAcl } from "@/api/waf/client"
import {
  useDeleteWafRule,
  useMoveWafRule,
  useSetWafRuleAction,
  useWafWebAclJson,
} from "@/api/waf/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { CopyButton } from "@/components/copy-button"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { toast } from "@/components/ui/toast"
import { switchActions, switchValue } from "../../api/waf/rule-order"
import { wafErrorMessage } from "./errors"
import { RuleDialog } from "./rule-dialog"
import { describeStatement } from "./rules"

/** A web ACL's rules in the order they run, with add, edit and delete. */
export function RulesSection({ where, acl }: { where: RegionParams; acl: WafWebAcl }) {
  const remove = useDeleteWafRule(where, acl)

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
        <div className="flex gap-2">
          <WebAclJson where={where} acl={acl} />
          <RuleDialog where={where} acl={acl} />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Set a rule to Count to see what it would match without acting on it: WAF records it and
        moves on.
      </p>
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
            {acl.rules.map((rule, index) => (
              <TableRow key={rule.name}>
                <TableCell className="text-right tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    {rule.priority}
                    <MoveButtons
                      where={where}
                      acl={acl}
                      rule={rule}
                      first={index === 0}
                      last={index === acl.rules.length - 1}
                    />
                  </span>
                </TableCell>
                <TableCell>{rule.name}</TableCell>
                <TableCell>
                  <ActionSwitch where={where} acl={acl} rule={rule} />
                </TableCell>
                <TableCell className="whitespace-normal break-words">
                  {describeStatement(rule.raw.Statement)}
                </TableCell>
                <TableCell>
                  <span className="flex items-center gap-1">
                    <RuleDialog where={where} acl={acl} rule={rule} />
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

/** A rule's action (or a group rule's override), changed when picked. */
function ActionSwitch({
  where,
  acl,
  rule,
}: {
  where: RegionParams
  acl: WafWebAcl
  rule: WafRule
}) {
  const set = useSetWafRuleAction(where, acl)
  async function onChange(next: string | null) {
    if (!next || next === switchValue(rule.raw)) return
    try {
      await set.mutateAsync({ name: rule.name, action: next })
    } catch (err) {
      toast.error(`Couldn't change rule ${rule.name}`, { description: wafErrorMessage(err) })
      return
    }
    toast.success(`Rule ${rule.name}: ${next}`)
  }
  return (
    <Select
      value={switchValue(rule.raw)}
      onValueChange={(next) => void onChange(next as string | null)}
    >
      <SelectTrigger
        aria-label={`Action of rule ${rule.name}`}
        size="sm"
        className="w-40"
        disabled={set.isPending}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {switchActions(rule.raw).map((action) => (
          <SelectItem key={action} value={action} label={action}>
            {action}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** Moves a rule one place earlier or later; the console renumbers the priorities. */
function MoveButtons({
  where,
  acl,
  rule,
  first,
  last,
}: {
  where: RegionParams
  acl: WafWebAcl
  rule: WafRule
  first: boolean
  last: boolean
}) {
  const move = useMoveWafRule(where, acl)
  async function onMove(delta: -1 | 1) {
    try {
      await move.mutateAsync({ name: rule.name, delta })
    } catch (err) {
      toast.error(`Couldn't move rule ${rule.name}`, { description: wafErrorMessage(err) })
    }
  }
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Run rule ${rule.name} earlier`}
        disabled={first || move.isPending}
        onClick={() => void onMove(-1)}
      >
        <ArrowUpIcon />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Run rule ${rule.name} later`}
        disabled={last || move.isPending}
        onClick={() => void onMove(1)}
      >
        <ArrowDownIcon />
      </Button>
    </>
  )
}

/** The whole web ACL as WAF returns it, to read and copy: the closest thing to a stack's code. */
function WebAclJson({ where, acl }: { where: RegionParams; acl: WafWebAcl }) {
  const [open, setOpen] = useState(false)
  const json = useWafWebAclJson(where, acl, open)
  return (
    <>
      <Button variant="outline" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <BracesIcon data-icon="inline-start" />
        {open ? "Hide JSON" : "JSON"}
      </Button>
      {open && (
        <section
          aria-label="Web ACL JSON"
          className="fixed inset-x-4 bottom-4 z-40 max-h-[50vh] overflow-auto rounded-lg border bg-background p-3 shadow-lg md:left-auto md:w-[36rem]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium">{acl.name} as JSON</span>
            <span className="flex items-center gap-1">
              {json.data && <CopyButton text={json.data} what="web ACL's JSON" />}
              <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
                Close
              </Button>
            </span>
          </div>
          {json.isError && (
            <p className="text-sm text-destructive">{wafErrorMessage(json.error)}</p>
          )}
          <pre className="font-mono text-xs">{json.data ?? "…"}</pre>
        </section>
      )}
    </>
  )
}
