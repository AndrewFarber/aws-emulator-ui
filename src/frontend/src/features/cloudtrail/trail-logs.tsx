import { useNavigate } from "@tanstack/react-router"
import { PencilIcon } from "lucide-react"
import { useState } from "react"

import type { TrailDetails } from "@/api/cloudtrail/client"
import { useUpdateTrail } from "@/api/cloudtrail/queries"
import { useLogGroups } from "@/api/cloudwatchlogs/queries"
import { useRoles } from "@/api/iam/queries"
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { logGroupName, logsUpdate } from "./trail-form"

/** Where the trail also delivers its events: a CloudWatch Logs log group, through a role. */
export function TrailLogs({ instance, trail }: { instance: string; trail: TrailDetails }) {
  const navigate = useNavigate()
  const group = trail.logGroupArn ? logGroupName(trail.logGroupArn) : undefined
  const role = trail.logsRoleArn?.split("/").at(-1)

  return (
    <section aria-labelledby="logs-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h2 id="logs-title" className="font-heading font-medium">
          CloudWatch Logs
        </h2>
        <EditLogsDialog instance={instance} trail={trail} />
      </div>
      {trail.logGroupArn ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Log group</dt>
          <dd className="min-w-0 break-words">
            {group ? (
              <Button
                variant="link"
                className="h-auto px-0 font-mono text-xs"
                onClick={() => navigate({ to: "/cloudwatchlogs/$group", params: { group } })}
              >
                {group}
              </Button>
            ) : (
              <span className="font-mono text-xs">{trail.logGroupArn}</span>
            )}
          </dd>
          <dt className="text-muted-foreground">Role</dt>
          <dd className="min-w-0 break-words">
            {role ? (
              <Button
                variant="link"
                className="h-auto px-0 font-mono text-xs"
                onClick={() => navigate({ to: "/iam/roles/$role", params: { role } })}
              >
                {role}
              </Button>
            ) : (
              "—"
            )}
          </dd>
        </dl>
      ) : (
        <p className="text-sm text-muted-foreground">
          Not delivering to CloudWatch Logs. Pick a log group and a role CloudTrail can assume to
          write to it.
        </p>
      )}
    </section>
  )
}

/** A picker's value for "stop delivering". */
const none = "none"

/**
 * Sets or clears the log group and role. The role isn't created here: it must
 * trust cloudtrail.amazonaws.com and allow logs:CreateLogStream and
 * logs:PutLogEvents on the group (the IAM console creates roles).
 */
function EditLogsDialog({ instance, trail }: { instance: string; trail: TrailDetails }) {
  const [open, setOpen] = useState(false)
  const [groupArn, setGroupArn] = useState(trail.logGroupArn ?? none)
  const [roleArn, setRoleArn] = useState(trail.logsRoleArn ?? "")
  const groups = useLogGroups(instance, "")
  const roles = useRoles(instance)
  const update = useUpdateTrail(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      setGroupArn(trail.logGroupArn ?? none)
      setRoleArn(trail.logsRoleArn ?? "")
      update.reset()
    }
  }

  const stopping = groupArn === none
  const ready = stopping ? trail.logGroupArn !== undefined : roleArn !== ""

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const destination = stopping ? undefined : { logGroupArn: groupArn, roleArn }
    try {
      await update.mutateAsync({ input: logsUpdate(trail.name, destination) })
    } catch {
      return // shown under the form
    }
    toast.success(
      stopping
        ? `Trail ${trail.name} no longer delivers to CloudWatch Logs`
        : `Trail ${trail.name} delivers to CloudWatch Logs`,
    )
    setOpen(false)
  }

  const groupList = groups.data ?? []
  const roleList = roles.data ?? []

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <PencilIcon data-icon="inline-start" />
        Edit CloudWatch Logs
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>CloudWatch Logs for trail {trail.name}</DialogTitle>
            <DialogDescription>
              CloudTrail writes each event to a log stream in the group, as well as to S3.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel>Log group</FieldLabel>
            <Select value={groupArn} onValueChange={(next) => setGroupArn(next ?? none)}>
              <SelectTrigger aria-label="Log group" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={none} label="Don't deliver">
                  Don't deliver
                </SelectItem>
                {groupList.map((g) => (
                  <SelectItem key={g.arn} value={g.arn} label={g.name}>
                    {g.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {groups.isSuccess && groupList.length === 0 && (
              <FieldDescription>
                No log groups in {instance}; create one in the CloudWatch Logs console.
              </FieldDescription>
            )}
          </Field>
          {!stopping && (
            <Field>
              <FieldLabel>Role</FieldLabel>
              <Select value={roleArn} onValueChange={(next) => setRoleArn(next ?? "")}>
                <SelectTrigger aria-label="Role" className="w-full">
                  <SelectValue placeholder="Pick a role" />
                </SelectTrigger>
                <SelectContent>
                  {roleList.map((r) => (
                    <SelectItem key={r.arn} value={r.arn} label={r.name}>
                      {r.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldDescription>
                It must trust cloudtrail.amazonaws.com and allow logs:CreateLogStream and
                logs:PutLogEvents on the group.
              </FieldDescription>
            </Field>
          )}
          {update.error && <FieldError>{errorMessage(update.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!ready || update.isPending}>
              {update.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
