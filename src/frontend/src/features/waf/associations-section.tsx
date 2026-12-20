import { LinkIcon, UnlinkIcon } from "lucide-react"
import { useState } from "react"
import { useUserPools } from "@/api/cognito/queries"
import { type WafWebAcl, wafResourceTypes } from "@/api/waf/client"
import {
  useAssociateWafWebAcl,
  useDisassociateWafWebAcl,
  useWafAssociations,
} from "@/api/waf/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { wafErrorMessage } from "./errors"

/** The name of a resource type AssociateWebACL takes. */
function resourceTypeLabel(value: string): string {
  return wafResourceTypes.find((t) => t.value === value)?.label ?? value
}

/**
 * The resources a web ACL is in front of. A Regional web ACL is put in front
 * of one with AssociateWebACL; a CloudFront one is named by the distribution
 * itself, so there is nothing to associate here.
 */
export function AssociationsSection({ instance, acl }: { instance: string; acl: WafWebAcl }) {
  return (
    <section aria-labelledby="associations-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h2 id="associations-title" className="font-heading font-medium">
          Associations
        </h2>
        {acl.scope === "REGIONAL" && <AssociateDialog instance={instance} acl={acl} />}
      </div>
      {acl.scope === "REGIONAL" ? (
        <RegionalAssociations instance={instance} acl={acl} />
      ) : (
        <p className="text-sm text-muted-foreground">
          A CloudFront distribution puts a web ACL in front of itself: set the distribution's web
          ACL (WebACLId) to this ARN in its settings. AssociateWebACL doesn't take distributions,
          and this list can't show them.
        </p>
      )}
    </section>
  )
}

function RegionalAssociations({ instance, acl }: { instance: string; acl: WafWebAcl }) {
  const associations = useWafAssociations(instance, acl.arn)
  const disassociate = useDisassociateWafWebAcl(instance)

  if (associations.isPending) {
    return <Skeleton className="h-16" />
  }
  if (associations.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list associations</AlertTitle>
        <AlertDescription>{errorMessage(associations.error)}</AlertDescription>
      </Alert>
    )
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        On this emulator a web ACL decides the requests to a Cognito user pool it's in front of
        (sign-in and sign-up calls, as in AWS). Other resources can be associated, but their
        requests aren't checked yet.
      </p>
      {associations.data.length === 0 ? (
        <p className="rounded-lg border p-4 text-sm text-muted-foreground">
          Not in front of any resource yet.
        </p>
      ) : (
        <Table aria-label="Associations">
          <TableHeader>
            <TableRow>
              <TableHead>Resource type</TableHead>
              <TableHead>Resource ARN</TableHead>
              <TableHead className="w-12">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {associations.data.map((a) => (
              <TableRow key={a.arn}>
                <TableCell>{resourceTypeLabel(a.resourceType)}</TableCell>
                <TableCell className="font-mono text-xs break-all whitespace-normal">
                  {a.arn}
                </TableCell>
                <TableCell>
                  <ConfirmButton
                    trigger={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove association with ${a.arn}`}
                      />
                    }
                    title="Remove this association?"
                    description={`The resource's requests are no longer checked by web ACL ${acl.name}.`}
                    confirmLabel="Remove"
                    agentConfirm={`Takes web ACL ${acl.name} away from ${a.arn}`}
                    done="Removed the association"
                    failed="Couldn't remove the association"
                    onConfirm={() => disassociate.mutateAsync(a.arn)}
                  >
                    <UnlinkIcon />
                  </ConfirmButton>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}

/** A Cognito user pool's ARN, in the region and account the web ACL's ARN names. */
function userPoolArn(aclArn: string, poolId: string): string {
  const [, , , region, account] = aclArn.split(":")
  return `arn:aws:cognito-idp:${region}:${account}:userpool/${poolId}`
}

/** Puts the web ACL in front of a resource: a user pool picked, or any ARN typed in. */
function AssociateDialog({ instance, acl }: { instance: string; acl: WafWebAcl }) {
  const [open, setOpen] = useState(false)
  const [resourceArn, setResourceArn] = useState("")
  const [poolId, setPoolId] = useState("")
  const associate = useAssociateWafWebAcl(instance, acl.arn)
  const pools = useUserPools(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      setResourceArn("")
      setPoolId("")
      associate.reset()
    }
  }

  const arn = resourceArn.trim()

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await associate.mutateAsync(arn)
    } catch {
      return // shown under the form
    }
    toast.success(`Put web ACL ${acl.name} in front of ${arn}`)
    setOpen(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>
        <LinkIcon data-icon="inline-start" />
        Associate resource
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Associate resource</DialogTitle>
            <DialogDescription>
              Puts {acl.name} in front of a regional resource, replacing any web ACL it had.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel>Cognito user pool</FieldLabel>
            <Select
              items={(pools.data ?? []).map((p) => ({ value: p.id, label: p.name }))}
              value={poolId || null}
              onValueChange={(next) => {
                const id = (next as string | null) ?? ""
                setPoolId(id)
                if (id) setResourceArn(userPoolArn(acl.arn, id))
              }}
            >
              <SelectTrigger aria-label="Cognito user pool" className="w-full">
                <SelectValue placeholder={pools.isPending ? "Loading…" : "Pick a user pool"} />
              </SelectTrigger>
              <SelectContent>
                {(pools.data ?? []).map((p) => (
                  <SelectItem key={p.id} value={p.id} label={p.name}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldDescription>Fills in the pool's ARN below.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="waf-resource-arn">Resource ARN</FieldLabel>
            <Input
              id="waf-resource-arn"
              autoComplete="off"
              spellCheck={false}
              required
              placeholder="arn:aws:apigateway:us-east-1::/restapis/abc123/stages/prod"
              value={resourceArn}
              onValueChange={(next) => setResourceArn(next)}
            />
            <FieldDescription>
              An API Gateway REST API stage, Application Load Balancer, AppSync API, Cognito user
              pool, App Runner service, Verified Access instance, Amplify app or Bedrock AgentCore
              gateway. HTTP APIs (API Gateway v2) can't have a web ACL.
            </FieldDescription>
          </Field>
          {associate.isError && <FieldError>{wafErrorMessage(associate.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={arn === "" || associate.isPending}>
              {associate.isPending ? "Associating…" : "Associate"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
