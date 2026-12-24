import { PlusIcon } from "lucide-react"
import { useState } from "react"
import type { RegionParams } from "@/api/types"

import { type VpcRuleProtocol, vpcRuleProtocols } from "@/api/vpc/client"
import { useAuthorizeSecurityGroupRule, useSecurityGroups } from "@/api/vpc/queries"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toast } from "@/components/ui/toast"
import { cidrProblem } from "./cidr"
import { protocolLabels } from "./labels"

/** Where a rule's traffic comes from (inbound) or goes to (outbound). */
type PeerKind = "cidr" | "group"

const peerKindLabels: Record<PeerKind, string> = {
  cidr: "CIDR block",
  group: "Security group",
}

/** The ports a rule covers, read from "443" or "8000-8080"; undefined when they aren't valid. */
function parsePorts(text: string): { from: number; to: number } | undefined {
  const [first, last, extra] = text.split("-").map((part) => part.trim())
  if (extra !== undefined) return undefined
  const from = Number(first)
  const to = last === undefined ? from : Number(last)
  const valid = (port: number) => Number.isInteger(port) && port >= 0 && port <= 65535
  if (first === "" || last === "" || !valid(from) || !valid(to) || from > to) return undefined
  return { from, to }
}

/** Adds an inbound or outbound rule to a security group. */
export function RuleDialog({
  where,
  groupId,
  vpcId,
  egress,
}: {
  where: RegionParams
  groupId: string
  /** The group's VPC: a rule can name another group of it. */
  vpcId: string
  egress: boolean
}) {
  const direction = egress ? "outbound" : "inbound"
  const peerWord = egress ? "Destination" : "Source"
  const [protocol, setProtocol] = useState<VpcRuleProtocol>("tcp")
  const [ports, setPorts] = useState("")
  const [peerKind, setPeerKind] = useState<PeerKind>("cidr")
  const [cidr, setCidr] = useState("")
  const [peerGroup, setPeerGroup] = useState("")
  const [description, setDescription] = useState("")
  const groups = useSecurityGroups(where, vpcId)
  const authorize = useAuthorizeSecurityGroupRule(where, groupId)

  const dialog = useFormDialog({
    mutation: authorize,
    onClose: () => {
      setProtocol("tcp")
      setPorts("")
      setPeerKind("cidr")
      setCidr("")
      setPeerGroup("")
      setDescription("")
    },
  })

  const withPorts = protocol === "tcp" || protocol === "udp"
  const portRange = parsePorts(ports)
  const portsProblem =
    withPorts && ports.trim() && !portRange
      ? "A port from 0 to 65535, or a range such as 8000-8080."
      : undefined
  const typedCidr = cidr.trim()
  const cidrIssue = typedCidr ? cidrProblem(typedCidr, 0, 32) : undefined
  const groupList = groups.data ?? []
  // The first group is picked until another one is.
  const chosenGroup = peerGroup || groupList[0]?.id || ""
  const peer = peerKind === "cidr" ? typedCidr : chosenGroup
  const peerValid = peerKind === "cidr" ? typedCidr !== "" && !cidrIssue : chosenGroup !== ""
  const portsValid = !withPorts || portRange !== undefined

  async function save() {
    await authorize.mutateAsync({
      egress,
      protocol,
      fromPort: portRange?.from,
      toPort: portRange?.to,
      peer,
      peerIsGroup: peerKind === "group",
      description: description.trim() || undefined,
    })
    toast.success(`Added ${direction} rule`)
  }

  const protocolItems = vpcRuleProtocols.map((p) => ({ value: p, label: protocolLabels[p] }))
  const peerKindItems = (["cidr", "group"] as const).map((k) => ({
    value: k,
    label: peerKindLabels[k],
  }))

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PlusIcon data-icon="inline-start" />
          Add {direction} rule
        </>
      }
      triggerRender={<Button variant="outline" size="sm" />}
      title={<>Add {direction} rule</>}
      description={
        egress
          ? "Allows traffic from this group's members to the destination."
          : "Allows traffic from the source to this group's members."
      }
      mutation={authorize}
      onSubmit={save}
      submitLabel="Add rule"
      pendingLabel="Adding…"
      disabled={!portsValid || !peerValid}
    >
      <Field>
        <FieldLabel>Protocol</FieldLabel>
        <Select
          items={protocolItems}
          value={protocol}
          onValueChange={(next) => setProtocol((next as VpcRuleProtocol | null) ?? "tcp")}
        >
          <SelectTrigger aria-label="Protocol" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {protocolItems.map((p) => (
              <SelectItem key={p.value} value={p.value} label={p.label}>
                {p.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      {withPorts && (
        <Field data-invalid={portsProblem ? true : undefined}>
          <FieldLabel htmlFor="rule-ports">Port or range</FieldLabel>
          <Input
            id="rule-ports"
            autoComplete="off"
            spellCheck={false}
            required
            aria-invalid={portsProblem ? true : undefined}
            className="font-mono"
            placeholder="443 or 8000-8080"
            value={ports}
            onValueChange={(next) => setPorts(next)}
          />
          {portsProblem && <FieldError>{portsProblem}</FieldError>}
        </Field>
      )}
      {!withPorts && (
        <FieldDescription>
          {protocol === "icmp" ? "Every ICMP type and code." : "Every protocol and port."}
        </FieldDescription>
      )}
      <Field>
        <FieldLabel>{peerWord} type</FieldLabel>
        <Select
          items={peerKindItems}
          value={peerKind}
          onValueChange={(next) => setPeerKind((next as PeerKind | null) ?? "cidr")}
        >
          <SelectTrigger aria-label={`${peerWord} type`} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {peerKindItems.map((k) => (
              <SelectItem key={k.value} value={k.value} label={k.label}>
                {k.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      {peerKind === "cidr" ? (
        <Field data-invalid={cidrIssue ? true : undefined}>
          <FieldLabel htmlFor="rule-cidr">{peerWord} CIDR block</FieldLabel>
          <Input
            id="rule-cidr"
            autoComplete="off"
            spellCheck={false}
            required
            aria-invalid={cidrIssue ? true : undefined}
            className="font-mono"
            placeholder="0.0.0.0/0"
            value={cidr}
            onValueChange={(next) => setCidr(next)}
          />
          {cidrIssue ? (
            <FieldError>{cidrIssue}</FieldError>
          ) : (
            <FieldDescription>0.0.0.0/0 is every IPv4 address.</FieldDescription>
          )}
        </Field>
      ) : (
        <Field>
          <FieldLabel>{peerWord} security group</FieldLabel>
          <Select
            items={groupList.map((g) => ({ value: g.id, label: `${g.name} (${g.id})` }))}
            value={chosenGroup}
            onValueChange={(next) => setPeerGroup((next as string) ?? "")}
          >
            <SelectTrigger aria-label={`${peerWord} security group`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {groupList.map((g) => (
                <SelectItem key={g.id} value={g.id} label={`${g.name} (${g.id})`}>
                  {g.name} ({g.id})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldDescription>Members of that group, in the same VPC.</FieldDescription>
        </Field>
      )}
      <Field>
        <FieldLabel htmlFor="rule-description">Description (optional)</FieldLabel>
        <Input
          id="rule-description"
          autoComplete="off"
          value={description}
          onValueChange={(next) => setDescription(next)}
        />
      </Field>
    </FormDialog>
  )
}
