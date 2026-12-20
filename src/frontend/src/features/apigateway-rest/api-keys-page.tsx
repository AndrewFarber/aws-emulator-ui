import { KeyRoundIcon, PlusIcon } from "lucide-react"
import { useState } from "react"

import {
  useApiKeys,
  useCreateApiKey,
  useDeleteApiKey,
  useRestApis,
  useUsagePlans,
} from "@/api/apigateway-rest/queries"
import { CallFailed } from "@/components/call-failed"
import { ConfirmDelete } from "@/components/confirm-delete"
import { CopyButton } from "@/components/copy-button"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Badge } from "@/components/ui/badge"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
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

/** The Select's value for no usage plan. */
const noPlan = "(none)"

/** API keys with their values, and the usage plans they belong to. */
export function ApiKeysPage() {
  const instance = useHealthyInstance()
  return (
    <section className="flex flex-col gap-4" aria-labelledby="keys-title">
      <PageBreadcrumb crumbs={[{ label: "API Gateway REST" }, { label: "API keys" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="keys-title" className="font-heading text-lg font-medium">
          API keys
        </h1>
        {instance && <CreateKeyDialog instance={instance} />}
      </div>
      {instance && <KeyList instance={instance} />}
    </section>
  )
}

function KeyList({ instance }: { instance: string }) {
  const keys = useApiKeys(instance)
  const plans = useUsagePlans(instance)
  const apis = useRestApis(instance)
  const remove = useDeleteApiKey(instance)
  if (keys.isPending || plans.isPending) return <Skeleton className="h-24" />
  const error = keys.error ?? plans.error
  if (error || !keys.data || !plans.data) {
    return <CallFailed error={error}>Couldn&apos;t read the API keys</CallFailed>
  }
  if (keys.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <KeyRoundIcon />
          </EmptyMedia>
          <EmptyTitle>No API keys yet</EmptyTitle>
          <EmptyDescription>A method that needs a key answers 403 without one.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  const apiName = (id: string) => apis.data?.find((a) => a.id === id)?.name ?? id
  return (
    <Table aria-label="API keys">
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Value</TableHead>
          <TableHead>Usage plans</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {keys.data.map((k) => {
          const inPlans = plans.data.filter((p) => p.keyIds.includes(k.id))
          return (
            <TableRow key={k.id}>
              <TableCell>
                {k.name} {!k.enabled && <Badge variant="outline">disabled</Badge>}
              </TableCell>
              <TableCell className="font-mono text-xs">
                {k.value && (
                  <span className="flex items-center gap-1">
                    {k.value.slice(0, 6)}…
                    <CopyButton text={k.value} what={`value of ${k.name}`} />
                  </span>
                )}
              </TableCell>
              <TableCell className="text-sm">
                {inPlans.length === 0
                  ? "None: no stage takes it"
                  : inPlans
                      .map(
                        (p) =>
                          `${p.name} (${p.stages.map((s) => `${apiName(s.apiId)}/${s.stage}`).join(", ")})`,
                      )
                      .join("; ")}
              </TableCell>
              <TableCell>
                <ConfirmDelete
                  what={`API key "${k.name}"`}
                  onConfirm={() => remove.mutateAsync(k.id)}
                />
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

function CreateKeyDialog({ instance }: { instance: string }) {
  const [name, setName] = useState("")
  const [plan, setPlan] = useState(noPlan)
  const plans = useUsagePlans(instance)
  const create = useCreateApiKey(instance)

  const dialog = useFormDialog({
    mutation: create,
    onClose: () => {
      setName("")
      setPlan(noPlan)
    },
  })

  async function save() {
    await create.mutateAsync({ name: name.trim(), ...(plan !== noPlan && { planId: plan }) })
    toast.success(`Created API key ${name.trim()}`)
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PlusIcon data-icon="inline-start" />
          Create API key
        </>
      }
      title="Create API key"
      description="Its value is generated; send it as the x-api-key header."
      mutation={create}
      onSubmit={save}
      submitLabel="Create"
      pendingLabel="Creating…"
      disabled={name.trim() === ""}
      contentClassName="sm:max-w-md"
    >
      <Field>
        <FieldLabel htmlFor="key-name">Name</FieldLabel>
        <Input
          id="key-name"
          autoComplete="off"
          spellCheck={false}
          value={name}
          onValueChange={(value) => setName(value)}
        />
      </Field>
      <Field>
        <FieldLabel>Usage plan</FieldLabel>
        <Select value={plan} onValueChange={(next) => setPlan((next as string) ?? noPlan)}>
          <SelectTrigger aria-label="Usage plan" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={noPlan} label="None">
              None
            </SelectItem>
            {(plans.data ?? []).map((p) => (
              <SelectItem key={p.id} value={p.id} label={p.name}>
                {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FieldDescription>A key works only for the stages of a plan it&apos;s in.</FieldDescription>
      </Field>
    </FormDialog>
  )
}
