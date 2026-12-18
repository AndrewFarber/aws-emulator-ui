import { RocketIcon } from "lucide-react"

import { type ApiGatewayApi, type ApiStage, apiInvokeUrl } from "@/api/apigateway/client"
import { useApiStages, useDeleteApiStage, useDeployApiStage } from "@/api/apigateway/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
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
import { errorMessage, formatDate } from "@/lib/format"
import { CreateStageDialog } from "./create-stage-dialog"

/** An API's stages with their invoke URLs, with create, deploy and delete. */
export function StagesSection({ instance, api }: { instance: string; api: ApiGatewayApi }) {
  const stages = useApiStages(instance, api.id)

  let body: React.ReactNode
  if (stages.isPending) {
    body = <Skeleton className="h-8" />
  } else if (stages.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list stages</AlertTitle>
        <AlertDescription>{errorMessage(stages.error)}</AlertDescription>
      </Alert>
    )
  } else if (stages.data.length === 0) {
    body = (
      <p className="text-sm text-muted-foreground">
        No stages yet, so nothing is served. Create the $default stage to serve the API at its
        endpoint.
      </p>
    )
  } else {
    body = (
      <Table aria-label="Stages">
        <TableHeader>
          <TableRow>
            <TableHead>Stage</TableHead>
            <TableHead>Invoke URL</TableHead>
            <TableHead>Deploys</TableHead>
            <TableHead>Deployment</TableHead>
            <TableHead>Last updated</TableHead>
            <TableHead className="w-32">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {stages.data.map((stage) => (
            <StageRow key={stage.name} instance={instance} api={api} stage={stage} />
          ))}
        </TableBody>
      </Table>
    )
  }

  const stageNames = stages.data?.map((s) => s.name) ?? []

  return (
    <section aria-labelledby="stages-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h2 id="stages-title" className="font-heading font-medium">
          Stages
        </h2>
        <CreateStageDialog instance={instance} apiId={api.id} existing={stageNames} />
      </div>
      {body}
    </section>
  )
}

function StageRow({
  instance,
  api,
  stage,
}: {
  instance: string
  api: ApiGatewayApi
  stage: ApiStage
}) {
  const deploy = useDeployApiStage(instance, api.id)
  const remove = useDeleteApiStage(instance, api.id)

  async function deployNow() {
    try {
      await deploy.mutateAsync({ stage: stage.name })
    } catch (err) {
      toast.error(`Couldn't deploy to stage ${stage.name}`, { description: errorMessage(err) })
      return
    }
    toast.success(`Deployed to stage ${stage.name}`)
  }

  return (
    <TableRow>
      <TableCell className="font-mono text-xs">{stage.name}</TableCell>
      <TableCell className="font-mono text-xs break-all">
        {api.endpoint ? apiInvokeUrl(api.endpoint, stage.name) : "—"}
      </TableCell>
      <TableCell>
        <Badge variant="outline">{stage.autoDeploy ? "Automatically" : "On deploy"}</Badge>
      </TableCell>
      <TableCell className="font-mono text-xs">{stage.deploymentId ?? "None yet"}</TableCell>
      <TableCell className="text-muted-foreground">{formatDate(stage.lastUpdated)}</TableCell>
      <TableCell>
        <span className="flex items-center justify-end gap-1">
          {!stage.autoDeploy && (
            <Button
              variant="outline"
              size="sm"
              aria-label={`Deploy to stage ${stage.name}`}
              disabled={deploy.isPending}
              onClick={deployNow}
            >
              <RocketIcon data-icon="inline-start" />
              {deploy.isPending ? "Deploying…" : "Deploy"}
            </Button>
          )}
          <ConfirmDelete
            what={`stage ${stage.name}`}
            description="Its invoke URL stops answering. This can't be undone."
            onConfirm={() => remove.mutateAsync(stage.name)}
          />
        </span>
      </TableCell>
    </TableRow>
  )
}
