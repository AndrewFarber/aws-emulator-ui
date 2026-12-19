import { useNavigate, useParams } from "@tanstack/react-router"
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ListFilterIcon,
  Trash2Icon,
  UnplugIcon,
} from "lucide-react"
import { Fragment, useState } from "react"

import type { EventBus, Rule, RuleTarget } from "@/api/eventbridge/client"
import {
  useDeleteRule,
  useEventBuses,
  useRemoveTarget,
  useRules,
  useRuleTargets,
  useSetRuleEnabled,
} from "@/api/eventbridge/queries"
import { topicName } from "@/api/sns/client"
import { ConfirmButton } from "@/components/confirm-button"
import { CopyButton } from "@/components/copy-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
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
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { AddTargetDialog } from "./add-target-dialog"
import { Archives } from "./archives"
import { CreateRuleDialog } from "./create-rule-dialog"
import { deliveryOf, inputOf } from "./events"
import { PutEventsDialog } from "./put-events-dialog"
import { RulePattern } from "./rule-pattern"

/** One event bus: its rules, each rule's targets, and putting events on it. */
export function BusPage() {
  const instance = useHealthyInstance()
  const { bus } = useParams({ from: "/eventbridge/$bus" })
  const navigate = useNavigate()

  return (
    <section className="flex flex-col gap-4" aria-labelledby="bus-title">
      <PageBreadcrumb
        crumbs={[
          { label: "EventBridge", onOpen: () => navigate({ to: "/eventbridge" }) },
          { label: bus },
        ]}
      />
      {instance ? (
        <BusView instance={instance} bus={bus} />
      ) : (
        <h1 id="bus-title" className="font-heading text-lg font-medium">
          {bus}
        </h1>
      )}
    </section>
  )
}

function BusView({ instance, bus }: { instance: string; bus: string }) {
  const buses = useEventBuses(instance)

  if (buses.isPending) {
    return <Skeleton className="h-32" />
  }
  if (buses.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open event bus {bus}</AlertTitle>
        <AlertDescription>{errorMessage(buses.error)}</AlertDescription>
      </Alert>
    )
  }
  const details = buses.data.find((b) => b.name === bus)
  if (!details) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open event bus {bus}</AlertTitle>
        <AlertDescription>
          No event bus named {bus} in {instance}.
        </AlertDescription>
      </Alert>
    )
  }
  return (
    <div className="flex flex-col gap-4">
      <Header instance={instance} bus={details} />
      <Rules instance={instance} bus={bus} />
      <Archives instance={instance} bus={details} />
    </div>
  )
}

function Header({ instance, bus }: { instance: string; bus: EventBus }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 id="bus-title" className="font-heading text-lg font-medium">
          {bus.name}
        </h1>
        <div className="flex min-w-0 items-center gap-1">
          <p className="truncate font-mono text-xs text-muted-foreground">{bus.arn}</p>
          <CopyButton text={bus.arn} what="bus's ARN" />
        </div>
        {bus.description && <p className="text-sm text-muted-foreground">{bus.description}</p>}
      </div>
      <div className="flex gap-2">
        <PutEventsDialog instance={instance} bus={bus.name} />
        <CreateRuleDialog instance={instance} bus={bus.name} />
      </div>
    </div>
  )
}

/** The number of columns in the rules table, so an opened rule's row spans them all. */
const ruleColumns = 6

function Rules({ instance, bus }: { instance: string; bus: string }) {
  const rules = useRules(instance, bus)
  // The rule whose targets are shown, if any.
  const [opened, setOpened] = useState<string | undefined>(undefined)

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
        <AlertTitle>Couldn't list rules</AlertTitle>
        <AlertDescription>{errorMessage(rules.error)}</AlertDescription>
      </Alert>
    )
  }
  if (rules.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ListFilterIcon />
          </EmptyMedia>
          <EmptyTitle>No rules yet</EmptyTitle>
          <EmptyDescription>
            Create a rule, add an SQS queue as its target, then put an event: it shows up in the
            queue.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table aria-label="Rules">
      <TableHeader>
        <TableRow>
          <TableHead className="w-10">
            <span className="sr-only">Targets</span>
          </TableHead>
          <TableHead>Name</TableHead>
          <TableHead>State</TableHead>
          <TableHead>Matches</TableHead>
          <TableHead>Targets</TableHead>
          <TableHead className="w-32">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rules.data.map((rule) => {
          const isOpen = opened === rule.name
          return (
            <Fragment key={rule.arn}>
              <TableRow>
                <TableCell>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-expanded={isOpen}
                    aria-label={`${isOpen ? "Hide" : "Show"} rule ${rule.name}`}
                    onClick={() => setOpened(isOpen ? undefined : rule.name)}
                  >
                    {isOpen ? <ChevronDownIcon /> : <ChevronRightIcon />}
                  </Button>
                </TableCell>
                <TableCell>
                  <div className="font-medium">{rule.name}</div>
                  {rule.description && (
                    <div className="text-xs text-muted-foreground">{rule.description}</div>
                  )}
                </TableCell>
                <TableCell>
                  {rule.enabled ? (
                    <Badge variant="secondary">Enabled</Badge>
                  ) : (
                    <Badge variant="outline">Disabled</Badge>
                  )}
                </TableCell>
                <TableCell className="max-w-md font-mono text-xs break-all">
                  {rule.eventPattern ?? rule.scheduleExpression}
                </TableCell>
                <TableCell>
                  <TargetCount instance={instance} bus={bus} rule={rule.name} />
                </TableCell>
                <TableCell>
                  <div className="flex items-center justify-end gap-1">
                    <EnableButton instance={instance} bus={bus} rule={rule} />
                    <DeleteRuleButton instance={instance} bus={bus} rule={rule} />
                  </div>
                </TableCell>
              </TableRow>
              {isOpen && (
                <TableRow>
                  <TableCell colSpan={ruleColumns} className="bg-muted/30 whitespace-normal">
                    <RulePattern instance={instance} bus={bus} rule={rule} />
                    <Targets instance={instance} bus={bus} rule={rule} />
                  </TableCell>
                </TableRow>
              )}
            </Fragment>
          )
        })}
      </TableBody>
    </Table>
  )
}

function TargetCount({ instance, bus, rule }: { instance: string; bus: string; rule: string }) {
  const targets = useRuleTargets(instance, bus, rule)
  if (targets.isPending) {
    return <Skeleton className="h-4 w-6" />
  }
  if (targets.isError) {
    return <span title={errorMessage(targets.error)}>?</span>
  }
  return <span className="tabular-nums">{targets.data.length}</span>
}

function EnableButton({ instance, bus, rule }: { instance: string; bus: string; rule: Rule }) {
  const setEnabled = useSetRuleEnabled(instance, bus)
  const label = rule.enabled ? "Disable" : "Enable"

  async function toggle() {
    try {
      await setEnabled.mutateAsync({ name: rule.name, enabled: !rule.enabled })
    } catch (err) {
      toast.error(`Couldn't ${label.toLowerCase()} rule ${rule.name}`, {
        description: errorMessage(err),
      })
    }
  }

  return (
    <Button variant="outline" size="sm" disabled={setEnabled.isPending} onClick={toggle}>
      {label}
    </Button>
  )
}

function DeleteRuleButton({ instance, bus, rule }: { instance: string; bus: string; rule: Rule }) {
  const deleteRule = useDeleteRule(instance, bus)
  const what = `rule "${rule.name}"`
  return (
    <ConfirmButton
      trigger={<Button variant="ghost" size="icon-sm" aria-label={`Delete ${what}`} />}
      title={`Delete ${what}?`}
      description="Its targets are removed first, then the rule. This can't be undone."
      confirmLabel="Delete"
      agentConfirm={`Removes the targets of ${what}, then permanently deletes it`}
      done={`Deleted ${what}`}
      failed={`Couldn't delete ${what}`}
      onConfirm={() => deleteRule.mutateAsync(rule.name)}
    >
      <Trash2Icon />
    </ConfirmButton>
  )
}

/** An opened rule's targets: where its events go, with adding and removing them. */
function Targets({ instance, bus, rule }: { instance: string; bus: string; rule: Rule }) {
  const targets = useRuleTargets(instance, bus, rule.name)

  return (
    <div className="flex flex-col gap-2 py-1">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-sm font-medium">Rule targets</h2>
        <AddTargetDialog instance={instance} bus={bus} rule={rule} />
      </div>
      {targets.isPending && <Skeleton className="h-8" />}
      {targets.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn't list targets</AlertTitle>
          <AlertDescription>{errorMessage(targets.error)}</AlertDescription>
        </Alert>
      )}
      {targets.isSuccess && targets.data.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No targets: events this rule matches go nowhere.
        </p>
      )}
      {targets.isSuccess && targets.data.length > 0 && (
        <Table aria-label={`Targets of rule ${rule.name}`}>
          <TableHeader>
            <TableRow>
              <TableHead>ID</TableHead>
              <TableHead>ARN</TableHead>
              <TableHead>Sends</TableHead>
              <TableHead>Delivery</TableHead>
              <TableHead className="w-12">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {targets.data.map((t) => (
              <TableRow key={t.id}>
                <TableCell className="font-mono text-xs">{t.id}</TableCell>
                <TableCell>
                  <TargetArn arn={t.arn} />
                </TableCell>
                <TableCell className="max-w-64 font-mono text-xs break-all">
                  {t.settings ? inputOf(t.settings) : "—"}
                </TableCell>
                <TableCell className="text-xs">
                  {(t.settings && deliveryOf(t.settings)) ?? "defaults"}
                </TableCell>
                <TableCell>
                  <RemoveTargetButton instance={instance} bus={bus} rule={rule.name} target={t} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}

/** A queue or topic target opens its page, where the rule's events arrive. */
function TargetArn({ arn }: { arn: string }) {
  const navigate = useNavigate()
  const name = topicName(arn)
  if (arn.startsWith("arn:aws:sqs:")) {
    return (
      <Button
        variant="link"
        className="h-auto px-0 font-mono text-xs"
        title={arn}
        onClick={() => navigate({ to: "/sqs/$queue", params: { queue: name } })}
      >
        {arn}
      </Button>
    )
  }
  if (arn.startsWith("arn:aws:sns:")) {
    return (
      <Button
        variant="link"
        className="h-auto px-0 font-mono text-xs"
        title={arn}
        onClick={() => navigate({ to: "/sns/topics/$topic", params: { topic: name } })}
      >
        {arn}
      </Button>
    )
  }
  return <span className="font-mono text-xs break-all">{arn}</span>
}

function RemoveTargetButton({
  instance,
  bus,
  rule,
  target,
}: {
  instance: string
  bus: string
  rule: string
  target: RuleTarget
}) {
  const removeTarget = useRemoveTarget(instance, bus, rule)
  const what = `target ${target.id} of rule ${rule}`
  return (
    <ConfirmButton
      trigger={<Button variant="ghost" size="icon-sm" aria-label={`Remove ${what}`} />}
      title={`Remove ${what}?`}
      description="The rule stops sending its events there. Policies granted to the rule stay."
      confirmLabel="Remove"
      agentConfirm={`Removes ${what}`}
      done={`Removed ${what}`}
      failed={`Couldn't remove ${what}`}
      onConfirm={() => removeTarget.mutateAsync(target.id)}
    >
      <UnplugIcon />
    </ConfirmButton>
  )
}
