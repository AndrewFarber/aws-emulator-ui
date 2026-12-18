import { useNavigate } from "@tanstack/react-router"
import { PercentIcon } from "lucide-react"

import type { SamplingStatistics, XRaySamplingRule } from "@/api/xray/client"
import {
  useDeleteSamplingRule,
  useSamplingRules,
  useSamplingStatistics,
} from "@/api/xray/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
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
import { isDefaultRule, ratePercent, ruleMatches } from "./sampling"
import { CreateSamplingRuleDialog, EditSamplingRuleDialog } from "./sampling-rule-dialog"

/**
 * X-Ray: its sampling rules in the order X-Ray applies them, with what each
 * matched and sampled recently; create, edit and delete.
 */
export function SamplingRulesPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()

  return (
    <section className="flex flex-col gap-4" aria-labelledby="rules-title">
      <PageBreadcrumb
        crumbs={[
          { label: "X-Ray", onOpen: () => navigate({ to: "/xray" }) },
          { label: "Sampling rules" },
        ]}
      />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 id="rules-title" className="font-heading text-lg font-medium">
          Sampling rules
        </h1>
        {instance && <CreateSamplingRuleDialog instance={instance} />}
      </div>
      <p className="text-sm text-muted-foreground">
        X-Ray's SDKs fetch these rules and decide which requests to record. Matched, sampled and
        borrowed come from what SDKs report, every 10 seconds; with none reporting they stay
        empty.
      </p>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <RuleTable instance={instance} />}
    </section>
  )
}

function RuleTable({ instance }: { instance: string }) {
  const rules = useSamplingRules(instance)
  const statistics = useSamplingStatistics(instance)

  if (rules.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (rules.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list sampling rules</AlertTitle>
        <AlertDescription>{errorMessage(rules.error)}</AlertDescription>
      </Alert>
    )
  }
  if (rules.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <PercentIcon />
          </EmptyMedia>
          <EmptyTitle>No sampling rules</EmptyTitle>
          <EmptyDescription>
            Create one here, or deploy a stack with an AWS::XRay::SamplingRule.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      {statistics.isError && (
        <Alert>
          <AlertTitle>Couldn't read what the rules sampled</AlertTitle>
          <AlertDescription>{errorMessage(statistics.error)}</AlertDescription>
        </Alert>
      )}
      <Table aria-label="Sampling rules">
        <TableHeader>
          <TableRow>
            <TableHead className="text-right">Priority</TableHead>
            <TableHead>Name</TableHead>
            <TableHead className="text-right">Reservoir</TableHead>
            <TableHead className="text-right">Rate</TableHead>
            <TableHead>Matches</TableHead>
            <TableHead className="text-right">Matched</TableHead>
            <TableHead className="text-right">Sampled</TableHead>
            <TableHead className="text-right">Borrowed</TableHead>
            <TableHead className="w-20">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rules.data.map((rule) => (
            <RuleRow
              key={rule.arn || rule.name}
              instance={instance}
              rule={rule}
              statistics={statistics.data?.get(rule.name)}
            />
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

function RuleRow({
  instance,
  rule,
  statistics,
}: {
  instance: string
  rule: XRaySamplingRule
  statistics: SamplingStatistics | undefined
}) {
  const remove = useDeleteSamplingRule(instance)
  const isDefault = isDefaultRule(rule)
  const count = (value: number | undefined) => (value === undefined ? "—" : String(value))

  return (
    <TableRow>
      <TableCell className="text-right tabular-nums">{rule.priority}</TableCell>
      <TableCell className="font-medium">{rule.name}</TableCell>
      <TableCell className="text-right tabular-nums">{rule.reservoir}/s</TableCell>
      <TableCell className="text-right tabular-nums">{ratePercent(rule.rate)}%</TableCell>
      <TableCell className="max-w-72 truncate font-mono text-xs">{ruleMatches(rule)}</TableCell>
      <TableCell className="text-right tabular-nums">{count(statistics?.matched)}</TableCell>
      <TableCell className="text-right tabular-nums">{count(statistics?.sampled)}</TableCell>
      <TableCell className="text-right tabular-nums">{count(statistics?.borrowed)}</TableCell>
      <TableCell>
        <span className="flex items-center gap-1">
          <EditSamplingRuleDialog instance={instance} rule={rule} />
          {!isDefault && (
            <ConfirmDelete
              what={`sampling rule ${rule.name}`}
              description="This can't be undone. SDKs stop using it the next time they fetch rules."
              onConfirm={() => remove.mutateAsync(rule.arn)}
            />
          )}
        </span>
      </TableCell>
    </TableRow>
  )
}
