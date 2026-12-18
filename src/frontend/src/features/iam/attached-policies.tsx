import { useNavigate } from "@tanstack/react-router"
import { LinkIcon } from "lucide-react"
import { useState } from "react"

import type { IamPrincipal } from "@/api/iam/client"
import {
  useAttachedPolicies,
  useAttachPolicy,
  useDetachPolicy,
  useIamPolicies,
} from "@/api/iam/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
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
import { isAwsManaged } from "./arns"

/** How many matching policies the picker lists at once. */
const pickerLimit = 25

/** The managed policies attached to a user or role; attach more, or detach one. */
export function AttachedPolicies({
  instance,
  principal,
}: {
  instance: string
  principal: IamPrincipal
}) {
  const attached = useAttachedPolicies(instance, principal)
  const detach = useDetachPolicy(instance, principal)
  const navigate = useNavigate()
  const openPolicy = (policy: string) =>
    navigate({ to: "/iam/policies/$policy", params: { policy } })

  let body: React.ReactNode
  if (attached.isPending) {
    body = <Skeleton className="h-16" />
  } else if (attached.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list attached policies</AlertTitle>
        <AlertDescription>{errorMessage(attached.error)}</AlertDescription>
      </Alert>
    )
  } else if (attached.data.length === 0) {
    body = <p className="text-sm text-muted-foreground">No managed policies attached.</p>
  } else {
    body = (
      <Table aria-label="Attached policies">
        <TableHeader>
          <TableRow>
            <TableHead>Policy</TableHead>
            <TableHead>ARN</TableHead>
            <TableHead className="w-12">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {attached.data.map((p) => (
            <TableRow key={p.arn}>
              <TableCell>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="link" className="h-auto px-0" onClick={() => openPolicy(p.name)}>
                    {p.name}
                  </Button>
                  {isAwsManaged(p.arn) && <Badge variant="outline">AWS managed</Badge>}
                </div>
              </TableCell>
              <TableCell className="font-mono text-xs text-muted-foreground break-all">
                {p.arn}
              </TableCell>
              <TableCell>
                <ConfirmButton
                  trigger={
                    <Button variant="ghost" size="sm" aria-label={`Detach policy ${p.name}`} />
                  }
                  title={`Detach policy ${p.name}?`}
                  description={`${principal.name} loses the permissions it grants. The policy itself stays.`}
                  confirmLabel="Detach"
                  agentConfirm={`Detaches policy ${p.name} from ${principal.type} ${principal.name}`}
                  done={`Detached policy ${p.name}`}
                  failed={`Couldn't detach policy ${p.name}`}
                  onConfirm={() => detach.mutateAsync(p.arn)}
                >
                  Detach
                </ConfirmButton>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )
  }

  const attachedArns = attached.data?.map((p) => p.arn) ?? []
  return (
    <section aria-labelledby="attached-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h2 id="attached-title" className="font-heading font-medium">
          Managed policies
        </h2>
        <AttachPolicyDialog instance={instance} principal={principal} attachedArns={attachedArns} />
      </div>
      {body}
    </section>
  )
}

/** Picks a managed policy, this account's or AWS's, and attaches it. */
function AttachPolicyDialog({
  instance,
  principal,
  attachedArns,
}: {
  instance: string
  principal: IamPrincipal
  attachedArns: string[]
}) {
  const [open, setOpen] = useState(false)
  const [includeAwsManaged, setIncludeAwsManaged] = useState(false)
  const [search, setSearch] = useState("")
  const policies = useIamPolicies(instance, includeAwsManaged)
  const attach = useAttachPolicy(instance, principal)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setSearch("")
      attach.reset()
    }
  }

  async function onAttach(name: string, arn: string) {
    try {
      await attach.mutateAsync(arn)
    } catch (err) {
      toast.error(`Couldn't attach policy ${name}`, { description: errorMessage(err) })
      return
    }
    toast.success(`Attached policy ${name}`)
    onOpenChange(false)
  }

  const needle = search.trim().toLowerCase()
  const candidates = (policies.data ?? [])
    .filter((p) => !attachedArns.includes(p.arn))
    .filter((p) => p.name.toLowerCase().includes(needle))
  const shown = candidates.slice(0, pickerLimit)

  let list: React.ReactNode
  if (policies.isPending) {
    list = <Skeleton className="h-16" />
  } else if (policies.isError) {
    list = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list policies</AlertTitle>
        <AlertDescription>{errorMessage(policies.error)}</AlertDescription>
      </Alert>
    )
  } else if (shown.length === 0) {
    list = (
      <p className="text-sm text-muted-foreground">
        No policies to attach{needle ? " match" : ""}. Create one under Policies
        {includeAwsManaged ? "" : ", or include AWS managed policies"}.
      </p>
    )
  } else {
    list = (
      <div className="max-h-80 overflow-auto">
        <Table aria-label="Policies to attach">
          <TableBody>
            {shown.map((p) => (
              <TableRow key={p.arn}>
                <TableCell>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="break-all">{p.name}</span>
                    {p.awsManaged && <Badge variant="outline">AWS managed</Badge>}
                  </div>
                </TableCell>
                <TableCell className="w-20 text-right">
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Attach ${p.name}`}
                    disabled={attach.isPending}
                    onClick={() => onAttach(p.name, p.arn)}
                  >
                    Attach
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {candidates.length > shown.length && (
          <p className="pt-2 text-xs text-muted-foreground">
            Showing {shown.length} of {candidates.length}; search to narrow them down.
          </p>
        )}
      </div>
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>
        <LinkIcon data-icon="inline-start" />
        Attach policy
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Attach policy</DialogTitle>
          <DialogDescription>
            To {principal.type} {principal.name}.
          </DialogDescription>
        </DialogHeader>
        <Input
          aria-label="Search policies"
          placeholder="Search policies"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          value={search}
          onValueChange={(value) => setSearch(value)}
        />
        <div className="flex items-center gap-3 text-sm">
          <Switch
            aria-label="Include AWS managed policies"
            checked={includeAwsManaged}
            onCheckedChange={setIncludeAwsManaged}
          />
          <span>Include AWS managed policies</span>
        </div>
        {list}
      </DialogContent>
    </Dialog>
  )
}
