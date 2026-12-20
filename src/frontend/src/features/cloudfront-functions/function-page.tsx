import { useNavigate, useParams } from "@tanstack/react-router"
import { RocketIcon, Trash2Icon } from "lucide-react"
import { useDistributionsUsingFunction } from "@/api/cloudfront/queries"
import type { CfFunctionDetails, CfFunctionStageDetails } from "@/api/cloudfront-functions/client"
import {
  useCfFunction,
  useDeleteCfFunction,
  useKeyValueStores,
  usePublishCfFunction,
} from "@/api/cloudfront-functions/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import { errorMessage, formatDate } from "@/lib/format"
import { FunctionCode } from "./function-code"
import { FunctionStatusBadge } from "./labels"
import { TestFunction } from "./test-function"

/** One CloudFront function: its stages, test it, edit its code, publish it, delete it. */
export function CloudFrontFunctionPage() {
  const instance = useHealthyInstance()
  const { name } = useParams({ from: "/cloudfront/functions/$name" })
  const navigate = useNavigate()
  const openList = () => navigate({ to: "/cloudfront/functions" })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="cf-function-title">
      <PageBreadcrumb
        crumbs={[
          { label: "CloudFront" },
          { label: "Functions", onOpen: openList },
          { label: name },
        ]}
      />
      {instance ? (
        <FunctionView instance={instance} name={name} onDeleted={openList} />
      ) : (
        <h1 id="cf-function-title" className="font-heading text-lg font-medium">
          {name}
        </h1>
      )}
    </section>
  )
}

function FunctionView({
  instance,
  name,
  onDeleted,
}: {
  instance: string
  name: string
  onDeleted: () => void
}) {
  const details = useCfFunction(instance, name)

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open function {name}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }
  const fn = details.data
  const status = (fn.live ?? fn.development).status

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 id="cf-function-title" className="font-heading text-lg font-medium">
              {fn.name}
            </h1>
            <FunctionStatusBadge status={status} />
            <span className="font-mono text-xs text-muted-foreground">{fn.runtime}</span>
          </div>
          <p className="truncate font-mono text-xs text-muted-foreground">{fn.arn}</p>
        </div>
        <div className="flex gap-2">
          <PublishButton instance={instance} fn={fn} />
          <DeleteFunctionButton instance={instance} name={fn.name} onDeleted={onDeleted} />
        </div>
      </div>
      <Details instance={instance} fn={fn} />
      <UsedBy instance={instance} arn={fn.arn} />
      <Tabs defaultValue="test">
        <TabsList aria-label="Function views">
          <TabsTrigger value="test">Test</TabsTrigger>
          <TabsTrigger value="code">Code</TabsTrigger>
        </TabsList>
        <TabsContent value="test" className="pt-3">
          <TestFunction instance={instance} fn={fn} />
        </TabsContent>
        <TabsContent value="code" className="pt-3">
          <FunctionCode instance={instance} fn={fn} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

/** The function's configuration, and both stages' versions. */
function Details({ instance, fn }: { instance: string; fn: CfFunctionDetails }) {
  const stages = [fn.development, fn.live].filter(
    (stage): stage is CfFunctionStageDetails => stage !== undefined,
  )
  return (
    <section aria-labelledby="cf-details-title" className="flex flex-col gap-3">
      <h2 id="cf-details-title" className="font-heading font-medium">
        Details
      </h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Runtime</dt>
        <dd className="font-mono text-xs">{fn.runtime}</dd>
        <dt className="text-muted-foreground">Comment</dt>
        <dd className="min-w-0 break-words">{fn.comment || "—"}</dd>
        <dt className="text-muted-foreground">Key value store</dt>
        <dd className="min-w-0">
          <AssociatedStore instance={instance} arn={fn.keyValueStoreArns[0]} />
        </dd>
      </dl>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Stage</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>ETag</TableHead>
            <TableHead>Last modified</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {stages.map((stage) => (
            <TableRow key={stage.stage}>
              <TableCell>{stage.stage}</TableCell>
              <TableCell>
                <FunctionStatusBadge status={stage.status} />
              </TableCell>
              <TableCell className="font-mono text-xs">{stage.etag}</TableCell>
              <TableCell className="text-muted-foreground">
                {stage.lastModified ? formatDate(stage.lastModified) : "—"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {!fn.live && (
        <p className="text-sm text-muted-foreground">
          Not published yet: only the DEVELOPMENT stage exists. Publish copies it to LIVE.
        </p>
      )}
    </section>
  )
}

/** The store a function reads, by name, opening its page; its ARN when it isn't listed. */
function AssociatedStore({ instance, arn }: { instance: string; arn: string | undefined }) {
  const stores = useKeyValueStores(instance)
  const navigate = useNavigate()
  if (!arn) return <span>None</span>
  const store = stores.data?.find((s) => s.arn === arn)
  if (!store) return <span className="font-mono text-xs break-all">{arn}</span>
  return (
    <Button
      variant="link"
      className="h-auto px-0"
      onClick={() => navigate({ to: "/cloudfront/kvs/$store", params: { store: store.name } })}
    >
      {store.name}
    </Button>
  )
}

/** Copies the DEVELOPMENT stage, as shown, to LIVE. */
function PublishButton({ instance, fn }: { instance: string; fn: CfFunctionDetails }) {
  const publish = usePublishCfFunction(instance)

  async function onPublish() {
    try {
      await publish.mutateAsync({ name: fn.name, etag: fn.development.etag })
    } catch (err) {
      toast.error(`Couldn't publish "${fn.name}"`, { description: errorMessage(err) })
      return
    }
    toast.success(`Published "${fn.name}" to LIVE`)
  }

  return (
    <Button variant="outline" disabled={publish.isPending} onClick={onPublish}>
      <RocketIcon data-icon="inline-start" />
      {publish.isPending ? "Publishing…" : "Publish"}
    </Button>
  )
}

/** Deletes the function, then goes back to the list. */
function DeleteFunctionButton({
  instance,
  name,
  onDeleted,
}: {
  instance: string
  name: string
  onDeleted: () => void
}) {
  const deleteFunction = useDeleteCfFunction(instance)
  const what = `function "${name}"`
  return (
    <ConfirmButton
      trigger={<Button variant="outline" />}
      title={`Delete ${what}?`}
      description="Both stages are deleted. CloudFront refuses while a distribution uses the function. This can't be undone."
      confirmLabel="Delete"
      agentConfirm={`Permanently deletes ${what}`}
      done={`Deleted ${what}`}
      failed={`Couldn't delete ${what}`}
      onConfirm={async () => {
        await deleteFunction.mutateAsync(name)
        onDeleted()
      }}
    >
      <Trash2Icon data-icon="inline-start" />
      Delete
    </ConfirmButton>
  )
}

/** The distributions and behaviors that run this function's LIVE stage, each a link. */
function UsedBy({ instance, arn }: { instance: string; arn: string }) {
  const navigate = useNavigate()
  const using = useDistributionsUsingFunction(instance, arn)
  return (
    <section aria-labelledby="cf-used-by-title" className="flex flex-col gap-2 text-sm">
      <h2 id="cf-used-by-title" className="font-heading font-medium">
        Used by
      </h2>
      {using.isPending && <Skeleton className="h-6" />}
      {using.isError && <p className="text-destructive">{errorMessage(using.error)}</p>}
      {using.data?.length === 0 && (
        <p className="text-muted-foreground">
          No distribution runs it. Publish it, then pick it on a distribution&apos;s behavior.
        </p>
      )}
      {using.data && using.data.length > 0 && (
        <ul className="flex flex-col gap-1">
          {using.data.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-2">
              <Button
                variant="link"
                className="h-auto px-0 font-mono"
                onClick={() =>
                  navigate({
                    to: "/cloudfront/distributions/$distribution",
                    params: { distribution: d.id },
                  })
                }
              >
                {d.id}
              </Button>
              <span className="text-muted-foreground">{d.behaviors.join(", ")}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
