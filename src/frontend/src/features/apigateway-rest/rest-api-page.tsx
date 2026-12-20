import { useNavigate, useParams, useSearch } from "@tanstack/react-router"
import { FileDownIcon, RocketIcon, Trash2Icon } from "lucide-react"
import { useState } from "react"

import {
  useDeleteRestApi,
  useDeploy,
  useExport,
  useRestApi,
  useStages,
} from "@/api/apigateway-rest/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { CopyButton } from "@/components/copy-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { ResourcesTab } from "./resources-tab"
import { isRestApiTab, type RestApiTab, restApiTabs } from "./rest-api-tabs"
import { StagesTab } from "./stages-tab"

/** One REST API: its resources (call any method) and its stages. */
export function RestApiPage() {
  const instance = useHealthyInstance()
  const { api } = useParams({ from: "/apigateway-rest/apis/$api" })
  const tab = useSearch({ from: "/apigateway-rest/apis/$api", select: (s) => s.tab ?? "resources" })
  const navigate = useNavigate()
  const openList = () => navigate({ to: "/apigateway-rest/apis" })
  const show = (next: RestApiTab) =>
    navigate({
      to: "/apigateway-rest/apis/$api",
      params: { api },
      search: next === "resources" ? {} : { tab: next },
      replace: true,
    })
  return (
    <section className="flex flex-col gap-4" aria-labelledby="rest-api-title">
      <PageBreadcrumb
        crumbs={[
          { label: "API Gateway REST" },
          { label: "REST APIs", onOpen: openList },
          { label: api },
        ]}
      />
      {instance ? (
        <ApiView instance={instance} id={api} tab={tab} onTab={show} onDeleted={openList} />
      ) : (
        <h1 id="rest-api-title" className="font-heading text-lg font-medium">
          {api}
        </h1>
      )}
    </section>
  )
}

function ApiView({
  instance,
  id,
  tab,
  onTab,
  onDeleted,
}: {
  instance: string
  id: string
  tab: RestApiTab
  onTab: (tab: RestApiTab) => void
  onDeleted: () => void
}) {
  const api = useRestApi(instance, id)
  const remove = useDeleteRestApi(instance)
  if (api.isPending) return <Skeleton className="h-24" />
  if (api.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t open REST API {id}</AlertTitle>
        <AlertDescription>{errorMessage(api.error)}</AlertDescription>
      </Alert>
    )
  }
  const a = api.data
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 id="rest-api-title" className="font-heading text-lg font-medium">
            {a.name}
          </h1>
          <p className="flex items-center gap-1 text-sm text-muted-foreground">
            <span className="font-mono text-xs">{a.id}</span>
            <CopyButton text={a.id} what="API ID" />· {a.endpointTypes.join(", ") || "EDGE"}
            {a.description && ` · ${a.description}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <DeployDialog instance={instance} id={id} />
          <ExportDialog instance={instance} id={id} />
          <ConfirmButton
            trigger={<Button variant="destructive" />}
            title={`Delete REST API ${a.name}?`}
            description="Its resources, methods, deployments and stages go with it."
            confirmLabel="Delete"
            agentConfirm={`Permanently deletes REST API ${a.name}`}
            done={`Deleted ${a.name}`}
            failed={`Couldn't delete ${a.name}`}
            onConfirm={async () => {
              await remove.mutateAsync(id)
              onDeleted()
            }}
          >
            <Trash2Icon data-icon="inline-start" />
            Delete API
          </ConfirmButton>
        </div>
      </div>
      <Tabs value={tab} onValueChange={(next) => isRestApiTab(next) && onTab(next)}>
        <TabsList aria-label="REST API tabs">
          {restApiTabs.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="resources" className="pt-3">
          <ResourcesTab instance={instance} apiId={id} />
        </TabsContent>
        <TabsContent value="stages" className="pt-3">
          <StagesTab instance={instance} apiId={id} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

/** Deploys the API as it is now to a stage: an existing one, or a new one by name. */
function DeployDialog({ instance, id }: { instance: string; id: string }) {
  const [open, setOpen] = useState(false)
  const [stage, setStage] = useState("dev")
  const [description, setDescription] = useState("")
  const stages = useStages(instance, id)
  const deploy = useDeploy(instance, id)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next && stages.data?.[0]) setStage(stages.data[0].name)
    if (!next) deploy.reset()
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await deploy.mutateAsync({ stage: stage.trim(), description })
    } catch {
      return // shown under the form
    }
    toast.success(`Deployed to ${stage.trim()}`)
    setOpen(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <RocketIcon data-icon="inline-start" />
        Deploy
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Deploy</DialogTitle>
            <DialogDescription>
              A stage serves the deployment it was given: changes reach it only when deployed.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="deploy-stage">Stage</FieldLabel>
            <Input
              id="deploy-stage"
              autoComplete="off"
              spellCheck={false}
              list="deploy-stages"
              value={stage}
              onValueChange={(value) => setStage(value)}
            />
            <datalist id="deploy-stages">
              {(stages.data ?? []).map((s) => (
                <option key={s.name} value={s.name} />
              ))}
            </datalist>
            <FieldDescription>An existing stage, or a new name to make one.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="deploy-description">Description</FieldLabel>
            <Input
              id="deploy-description"
              autoComplete="off"
              value={description}
              onValueChange={(value) => setDescription(value)}
            />
          </Field>
          {deploy.isError && <FieldError>{errorMessage(deploy.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={stage.trim() === "" || deploy.isPending}>
              {deploy.isPending ? "Deploying…" : "Deploy"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** A stage as OpenAPI 3 JSON, with API Gateway's extensions, to copy. */
function ExportDialog({ instance, id }: { instance: string; id: string }) {
  const [open, setOpen] = useState(false)
  const stages = useStages(instance, id)
  const [stage, setStage] = useState<string>()
  const chosen = open ? (stage ?? stages.data?.[0]?.name) : undefined
  const exported = useExport(instance, id, chosen)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" />}>
        <FileDownIcon data-icon="inline-start" />
        Export
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Export as OpenAPI 3</DialogTitle>
          <DialogDescription>What a stage serves, as JSON.</DialogDescription>
        </DialogHeader>
        {stages.data?.length === 0 ? (
          <p className="text-sm text-muted-foreground">No stages yet: deploy first.</p>
        ) : (
          <>
            <Select
              value={chosen ?? null}
              onValueChange={(next) => setStage((next as string) ?? undefined)}
            >
              <SelectTrigger aria-label="Stage" className="w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(stages.data ?? []).map((s) => (
                  <SelectItem key={s.name} value={s.name} label={s.name}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {exported.isPending && chosen && <Skeleton className="h-40" />}
            {exported.isError && <FieldError>{errorMessage(exported.error)}</FieldError>}
            {exported.data && (
              <>
                <pre className="max-h-[60vh] overflow-auto rounded-lg border p-3 font-mono text-xs">
                  {exported.data}
                </pre>
                <DialogFooter>
                  <CopyButton text={exported.data} what="the OpenAPI document" />
                </DialogFooter>
              </>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
