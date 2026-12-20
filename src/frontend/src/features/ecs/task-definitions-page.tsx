import { useNavigate, useSearch } from "@tanstack/react-router"
import { CopyPlusIcon } from "lucide-react"
import { useState } from "react"

import { parseRevision, revisionLabel } from "@/api/ecs/map"
import {
  useDeregister,
  useFamilies,
  useRegister,
  useRevision,
  useRevisions,
} from "@/api/ecs/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { CopyButton } from "@/components/copy-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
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
import { FieldError } from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { starterTaskDefinition } from "./run"

const route = "/ecs/task-definitions"

/** Task definitions: families, then a family's revisions, then one revision whole. */
export function TaskDefinitionsPage() {
  const instance = useHealthyInstance()
  const search = useSearch({ from: route })
  const navigate = useNavigate()
  const pick = (family: string, revision?: string) =>
    navigate({ to: route, search: { family, ...(revision && { revision }) }, replace: true })
  return (
    <section className="flex flex-col gap-4" aria-labelledby="definitions-title">
      <PageBreadcrumb crumbs={[{ label: "ECS" }, { label: "Task definitions" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="definitions-title" className="font-heading text-lg font-medium">
          Task definitions
        </h1>
        {instance && (
          <RegisterDialog
            instance={instance}
            json={starterTaskDefinition}
            label="Register task definition"
            description="A family and its containers; registering it again makes the next revision."
            onRegistered={(revision) =>
              pick(revision.slice(0, revision.lastIndexOf(":")), revision)
            }
          />
        )}
      </div>
      {instance && (
        <div className="grid gap-6 lg:grid-cols-[14rem_1fr]">
          <Families instance={instance} current={search.family} onPick={(f) => pick(f)} />
          {search.family ? (
            <Revisions
              instance={instance}
              family={search.family}
              current={search.revision}
              onPick={(r) => pick(search.family ?? "", r)}
            />
          ) : (
            <p className="text-sm text-muted-foreground">Choose a family.</p>
          )}
        </div>
      )}
    </section>
  )
}

function Families({
  instance,
  current,
  onPick,
}: {
  instance: string
  current: string | undefined
  onPick: (family: string) => void
}) {
  const families = useFamilies(instance)
  if (families.isPending) return <Skeleton className="h-24" />
  if (families.isError) return <FieldError>{errorMessage(families.error)}</FieldError>
  if (families.data.length === 0) {
    return <p className="text-sm text-muted-foreground">No task definitions yet.</p>
  }
  return (
    <nav aria-label="Families" className="flex flex-col gap-1">
      {families.data.map((f) => (
        <Button
          key={f}
          variant={f === current ? "secondary" : "ghost"}
          className="justify-start"
          onClick={() => onPick(f)}
        >
          {f}
        </Button>
      ))}
    </nav>
  )
}

function Revisions({
  instance,
  family,
  current,
  onPick,
}: {
  instance: string
  family: string
  current: string | undefined
  onPick: (revision: string) => void
}) {
  const revisions = useRevisions(instance, family)
  if (revisions.isPending) return <Skeleton className="h-24" />
  if (revisions.isError) return <FieldError>{errorMessage(revisions.error)}</FieldError>
  const shown = revisions.data.find((arn) => revisionLabel(arn) === current) ?? revisions.data[0]
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <ul className="flex flex-wrap gap-1" aria-label="Revisions">
        {revisions.data.map((arn) => (
          <li key={arn}>
            <Button
              size="sm"
              variant={arn === shown ? "secondary" : "outline"}
              onClick={() => onPick(revisionLabel(arn))}
            >
              {revisionLabel(arn)}
            </Button>
          </li>
        ))}
      </ul>
      {shown && <RevisionView instance={instance} arn={shown} onRegistered={onPick} />}
    </div>
  )
}

function RevisionView({
  instance,
  arn,
  onRegistered,
}: {
  instance: string
  arn: string
  onRegistered: (revision: string) => void
}) {
  const revision = useRevision(instance, arn)
  const deregister = useDeregister(instance)
  if (revision.isPending) return <Skeleton className="h-40" />
  if (revision.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t read {revisionLabel(arn)}</AlertTitle>
        <AlertDescription>{errorMessage(revision.error)}</AlertDescription>
      </Alert>
    )
  }
  const { definition: d, json } = revision.data
  return (
    <section aria-label={`Revision ${revisionLabel(arn)}`} className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="font-mono font-medium">{revisionLabel(arn)}</h2>
          <Badge variant={d.status === "ACTIVE" ? "secondary" : "outline"}>{d.status}</Badge>
        </div>
        <div className="flex flex-wrap gap-2">
          <RegisterDialog
            instance={instance}
            json={json}
            label="New revision"
            description="From this one: edit what changes (an image tag, an environment variable), then register it as the family's next revision."
            onRegistered={onRegistered}
          />
          {d.status === "ACTIVE" && (
            <ConfirmButton
              trigger={<Button variant="outline" />}
              title={`Deregister ${revisionLabel(arn)}?`}
              description="It can't run new tasks or services; running ones go on. It stays listed as INACTIVE."
              confirmLabel="Deregister"
              agentConfirm={`Deregisters task definition ${revisionLabel(arn)}`}
              done={`Deregistered ${revisionLabel(arn)}`}
              failed={`Couldn't deregister ${revisionLabel(arn)}`}
              onConfirm={() => deregister.mutateAsync(arn)}
            >
              Deregister
            </ConfirmButton>
          )}
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        {d.compatibilities.join(", ") || "EC2"} · {d.networkMode ?? "bridge"}
        {d.cpu && ` · ${d.cpu} CPU units`}
        {d.memory && ` · ${d.memory} MiB`}
        {d.executionRoleArn && ` · execution role ${d.executionRoleArn.split("/").pop()}`}
        {d.taskRoleArn && ` · task role ${d.taskRoleArn.split("/").pop()}`}
      </p>
      <Table aria-label="Container definitions">
        <TableHeader>
          <TableRow>
            <TableHead>Container</TableHead>
            <TableHead>Image</TableHead>
            <TableHead>Command</TableHead>
            <TableHead>Ports</TableHead>
            <TableHead>Environment</TableHead>
            <TableHead>Logs</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {d.containers.map((c) => (
            <TableRow key={c.name}>
              <TableCell className="font-medium">
                {c.name}
                {c.essential && (
                  <span className="ml-1 text-xs text-muted-foreground">essential</span>
                )}
              </TableCell>
              <TableCell className="font-mono text-xs">{c.image}</TableCell>
              <TableCell
                className="max-w-xs truncate font-mono text-xs"
                title={c.command.join(" ")}
              >
                {c.command.join(" ") || "—"}
              </TableCell>
              <TableCell className="text-sm">{c.ports.join(", ") || "—"}</TableCell>
              <TableCell className="font-mono text-xs">
                {c.environment.map((e) => `${e.key}=${e.value}`).join(" ") || "—"}
              </TableCell>
              <TableCell className="font-mono text-xs">
                {c.logs ? `${c.logs.group} › ${c.logs.prefix || "(no prefix)"}` : "—"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div className="flex items-center gap-1">
        <h3 className="text-sm font-medium">JSON</h3>
        <CopyButton text={json} what="the task definition's JSON" />
      </div>
      <pre className="max-h-96 overflow-auto rounded-lg border p-3 font-mono text-xs">{json}</pre>
    </section>
  )
}

/** Registers a task definition from JSON: a starter, or an edited copy of a revision. */
function RegisterDialog({
  instance,
  json,
  label,
  description,
  onRegistered,
}: {
  instance: string
  json: string
  label: string
  description: string
  onRegistered: (revision: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(json)
  const register = useRegister(instance)
  const parsed = parseRevision(text)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next) setText(json)
    else register.reset()
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!("input" in parsed)) return
    let arn: string
    try {
      arn = await register.mutateAsync(parsed.input)
    } catch {
      return // shown under the form
    }
    toast.success(`Registered ${revisionLabel(arn)}`)
    setOpen(false)
    onRegistered(revisionLabel(arn))
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <CopyPlusIcon data-icon="inline-start" />
        {label}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{label}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <Textarea
            aria-label="Task definition JSON"
            spellCheck={false}
            className="min-h-96 font-mono text-xs"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {"problem" in parsed && <FieldError>{parsed.problem}</FieldError>}
          {register.isError && <FieldError>{errorMessage(register.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={"problem" in parsed || register.isPending}>
              {register.isPending ? "Registering…" : "Register"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
