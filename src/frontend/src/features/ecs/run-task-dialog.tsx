import { PlayIcon } from "lucide-react"
import { useEffect, useState } from "react"
import { useFamilies, useRevision, useRevisions, useRunTask, useSubnets } from "@/api/ecs/queries"
import type { RegionParams } from "@/api/types"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { commandArgs } from "./run"

/**
 * Runs a task definition's latest revision on Fargate: a count, a subnet, a
 * public IP (on: this release starts only tasks that have one), and
 * optionally another command for its first container.
 */
export function RunTaskDialog({
  where,
  cluster,
  onStarted,
}: {
  where: RegionParams
  cluster: string
  onStarted: (task: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [family, setFamily] = useState<string>()
  const [count, setCount] = useState("1")
  const [subnet, setSubnet] = useState("")
  const [publicIp, setPublicIp] = useState(true)
  const [command, setCommand] = useState("")
  const families = useFamilies(where)
  const subnets = useSubnets(where)
  const revisions = useRevisions(where, family)
  const latest = useRevision(where, revisions.data?.[0])
  const run = useRunTask(where)
  const container = latest.data?.definition.containers[0]
  const n = Number(count)
  const countOk = Number.isInteger(n) && n >= 1 && n <= 10

  // The first subnet, until another is picked.
  useEffect(() => {
    if (subnet === "" && subnets.data?.[0]) setSubnet(subnets.data[0].id)
  }, [subnet, subnets.data])

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setCommand("")
      run.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!family) return
    const args = commandArgs(command)
    let ids: string[]
    try {
      ids = await run.mutateAsync({
        cluster,
        taskDefinition: family,
        count: n,
        subnet,
        publicIp,
        ...(args.length > 0 && container && { command: { container: container.name, args } }),
      })
    } catch {
      return // shown under the form
    }
    toast.success(ids.length === 1 ? "Started a task" : `Started ${ids.length} tasks`)
    onOpenChange(false)
    if (ids[0]) onStarted(ids[0])
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlayIcon data-icon="inline-start" />
        Run task
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Run task</DialogTitle>
            <DialogDescription>On Fargate, in cluster {cluster}.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel>Task definition</FieldLabel>
            <Select
              value={family ?? null}
              onValueChange={(next) => setFamily((next as string) ?? undefined)}
            >
              <SelectTrigger aria-label="Task definition" className="w-full">
                <SelectValue placeholder={families.isPending ? "Reading…" : "Choose a family"} />
              </SelectTrigger>
              <SelectContent>
                {(families.data ?? []).map((f) => (
                  <SelectItem key={f} value={f} label={f}>
                    {f}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldDescription>
              {latest.data
                ? `Revision ${latest.data.definition.revision}, the latest.`
                : "Its latest active revision runs."}
            </FieldDescription>
          </Field>
          <div className="flex flex-wrap gap-4">
            <Field className="w-28" data-invalid={countOk ? undefined : true}>
              <FieldLabel htmlFor="task-count">Tasks</FieldLabel>
              <Input
                id="task-count"
                type="number"
                min={1}
                max={10}
                value={count}
                onValueChange={(value) => setCount(value)}
              />
            </Field>
            <Field className="w-72">
              <FieldLabel>Subnet</FieldLabel>
              <Select
                value={subnet || null}
                onValueChange={(next) => setSubnet((next as string) ?? "")}
              >
                <SelectTrigger aria-label="Subnet" className="w-full">
                  <SelectValue placeholder="No subnet" />
                </SelectTrigger>
                <SelectContent>
                  {(subnets.data ?? []).map((s) => (
                    <SelectItem key={s.id} value={s.id} label={`${s.id} (${s.cidr})`}>
                      {s.id} ({s.cidr}, {s.zone})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <div className="flex items-start gap-3 text-sm">
            <Switch aria-label="Public IP" checked={publicIp} onCheckedChange={setPublicIp} />
            <span>
              Public IP. This release starts only tasks that have one: without, a task stays
              pending.
            </span>
          </div>
          {container && (
            <Field>
              <FieldLabel htmlFor="task-command">Command for {container.name}</FieldLabel>
              <Textarea
                id="task-command"
                spellCheck={false}
                className="min-h-20 font-mono text-xs"
                placeholder={container.command.join("\n") || "Its image's own, when empty"}
                value={command}
                onChange={(e) => setCommand(e.target.value)}
              />
              <FieldDescription>
                One argument a line; empty keeps the definition&apos;s.
              </FieldDescription>
            </Field>
          )}
          {run.isError && <FieldError>{errorMessage(run.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!family || !countOk || subnet === "" || run.isPending}>
              {run.isPending ? "Starting…" : "Run"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
