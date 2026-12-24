// Deploys an assembly (cdk.out, what a CDK app synthesizes) onto the instance:
// choose its folder, see what the release doesn't create, strip its custom
// resources if needed, deploy, and see what to check afterwards.

import { useMutation, useQuery } from "@tanstack/react-query"
import { FolderOpenIcon, RocketIcon, ScissorsIcon } from "lucide-react"
import { useEffect, useState } from "react"
import { assemblies, updateNeedsConfirmation } from "@/api/assemblies"
import { EngineError } from "@/api/client"
import type { CheckedResource, DeploymentProgress, DeployResult, RegionParams } from "@/api/types"
import { CallFailed } from "@/components/call-failed"
import { ConfirmButton } from "@/components/confirm-button"
import { useWhere } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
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
import { errorMessage } from "@/lib/format"
import { whereText } from "@/lib/region-choice"

export function DeployPage() {
  const where = useWhere()
  return (
    <section className="flex flex-col gap-4" aria-labelledby="deploy-title">
      <PageBreadcrumb crumbs={[{ label: "CloudFormation" }, { label: "Deploy" }]} />
      <h1 id="deploy-title" className="font-heading text-lg font-medium">
        Deploy a CDK app
      </h1>
      <p className="text-sm text-muted-foreground">
        Choose an assembly (the cdk.out folder a CDK app synthesizes). AWS Emulator UI deploys it as
        it is, through the CDK's own toolkit; it never synthesizes the app or runs its code.
      </p>
      <Deploy where={where} />
    </section>
  )
}

function Deploy({ where }: { where: RegionParams }) {
  const [assembly, setAssembly] = useState<string>()
  const choose = async () => {
    const choice = await assemblies.chooseFolder("Choose an assembly (cdk.out)")
    if (!choice.canceled) setAssembly(choice.path)
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" onClick={() => void choose()}>
          <FolderOpenIcon data-icon="inline-start" />
          Choose assembly
        </Button>
        {assembly && (
          <p className="text-sm">
            Assembly: <code className="text-xs text-muted-foreground">{assembly}</code>
          </p>
        )}
      </div>
      {assembly && (
        // A new assembly starts fresh.
        <AssemblySteps key={assembly} where={where} assembly={assembly} onStripped={setAssembly} />
      )}
    </div>
  )
}

function AssemblySteps({
  where,
  assembly,
  onStripped,
}: {
  where: RegionParams
  assembly: string
  onStripped: (stripped: string) => void
}) {
  const check = useQuery({
    queryKey: ["assembly", where, assembly],
    queryFn: () => assemblies.check(where.instance, assembly),
  })
  if (check.isPending) {
    return <Skeleton className="h-24" />
  }
  if (check.isError) {
    return <CallFailed error={check.error}>Couldn't read the assembly</CallFailed>
  }
  const custom = check.data.resources.filter((r) => r.custom)
  const notCreated = check.data.resources.filter((r) => r.created === false && !r.custom)
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm">
        {plural(check.data.resources.length, "stack resource")}; {custom.length} custom,{" "}
        {notCreated.length} of a type this release doesn't create.
      </p>
      {notCreated.length > 0 && (
        <ResourceTable label="Not created by this release" resources={notCreated} />
      )}
      {custom.length > 0 && (
        <>
          <Alert>
            <AlertTitle>The emulator can't run custom resources yet</AlertTitle>
            <AlertDescription>
              Its CloudFormation has been seen failing on them, and skipping them while reporting
              success. Strip them into a new folder to deploy the rest; this folder stays as it is.
            </AlertDescription>
          </Alert>
          <ResourceTable label="Custom resources" resources={custom} />
          <StripButton assembly={assembly} onStripped={onStripped} />
        </>
      )}
      {/* A confirmation holds for the stacks checked in one region only: another starts fresh. */}
      <DeployButton key={whereText(where)} where={where} assembly={assembly} />
    </div>
  )
}

/** "1 stack resource", "2 stack resources". */
function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`
}

function ResourceTable({ label, resources }: { label: string; resources: CheckedResource[] }) {
  return (
    <Table aria-label={label}>
      <TableHeader>
        <TableRow>
          <TableHead>{label}</TableHead>
          <TableHead>Type</TableHead>
          <TableHead>Template</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {resources.map((r) => (
          <TableRow key={`${r.template} ${r.logicalId}`}>
            <TableCell className="font-mono text-xs" title={r.path}>
              {r.logicalId}
            </TableCell>
            <TableCell className="font-mono text-xs">{r.type}</TableCell>
            <TableCell className="text-xs text-muted-foreground">{r.template}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function StripButton({
  assembly,
  onStripped,
}: {
  assembly: string
  onStripped: (stripped: string) => void
}) {
  const strip = useMutation({
    mutationFn: async () => {
      const choice = await assemblies.chooseFolder(
        "Choose an empty folder for the stripped assembly",
      )
      if (choice.canceled) return undefined
      await assemblies.strip(assembly, choice.path)
      return choice.path
    },
    onSuccess: (stripped) => {
      if (stripped) onStripped(stripped)
    },
  })
  return (
    <div className="flex flex-col gap-2">
      <div>
        <Button variant="outline" disabled={strip.isPending} onClick={() => strip.mutate()}>
          <ScissorsIcon data-icon="inline-start" />
          Strip custom resources
        </Button>
      </div>
      {strip.isError && <CallFailed error={strip.error}>Couldn't strip it</CallFailed>}
    </div>
  )
}

function DeployButton({ where, assembly }: { where: RegionParams; assembly: string }) {
  const [progress, setProgress] = useState<DeploymentProgress[]>([])
  const deploy = useMutation({
    mutationFn: (confirmUpdate: boolean) => assemblies.deploy(where, assembly, confirmUpdate),
    onMutate: () => setProgress([]),
  })
  useEffect(
    () => assemblies.onProgress(where.instance, (line) => setProgress((lines) => [...lines, line])),
    [where],
  )
  const needsConfirmation =
    deploy.error instanceof EngineError && deploy.error.code === updateNeedsConfirmation

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-3">
        <Button disabled={deploy.isPending} onClick={() => deploy.mutate(false)}>
          <RocketIcon data-icon="inline-start" />
          {deploy.isPending ? "Deploying…" : "Deploy"}
        </Button>
        {needsConfirmation && (
          <ConfirmButton
            trigger={<Button variant="destructive" disabled={deploy.isPending} />}
            title="Update the existing stacks?"
            description="Stacks with these names already exist on the instance. Deploying changes them, which may replace or delete their stack resources."
            confirmLabel="Update stacks"
            agentConfirm={`Updates existing stacks on ${whereText(where)}`}
            done="Deployed"
            failed="The deployment failed"
            onConfirm={() => deploy.mutateAsync(true)}
          >
            Update existing stacks
          </ConfirmButton>
        )}
      </div>
      {progress.length > 0 && (
        <pre
          role="log"
          aria-label="Deployment progress"
          className="max-h-64 overflow-y-auto rounded-md bg-muted p-3 font-mono text-xs whitespace-pre-wrap"
        >
          {progress.map((line) => line.message).join("\n")}
        </pre>
      )}
      {deploy.isError && (
        <Alert variant={needsConfirmation ? "default" : "destructive"}>
          <AlertTitle>
            {needsConfirmation ? "Confirm the update" : "The deployment failed"}
          </AlertTitle>
          <AlertDescription>{errorMessage(deploy.error)}</AlertDescription>
        </Alert>
      )}
      {deploy.isSuccess && <DeployOutcome result={deploy.data} />}
    </div>
  )
}

function DeployOutcome({ result }: { result: DeployResult }) {
  const unsure = [...result.notCreated, ...result.customResources]
  return (
    <div className="flex flex-col gap-3">
      {result.stacks.map((stack) => (
        <div key={stack.name} className="flex flex-col gap-1">
          <h2 className="font-heading font-medium">
            {stack.name} <Badge variant="outline">deployed</Badge>
          </h2>
          {Object.entries(stack.outputs).map(([name, value]) => (
            <p key={name} className="text-sm">
              <span className="font-mono text-xs text-muted-foreground">{name}</span>{" "}
              <span className="font-mono text-xs">{value}</span>
            </p>
          ))}
        </div>
      ))}
      <Alert>
        <AlertTitle>A successful deploy doesn't prove every stack resource exists</AlertTitle>
        <AlertDescription>
          {unsure.length > 0
            ? `Check these in their own services: ${unsure.map((r) => r.logicalId).join(", ")}.`
            : "The emulator's CloudFormation has reported success while skipping stack resources; check the important ones in their own services."}
        </AlertDescription>
      </Alert>
    </div>
  )
}
