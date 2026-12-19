import { useNavigate, useParams } from "@tanstack/react-router"

import type { EcrRepository } from "@/api/ecr/client"
import { useEcrRepository } from "@/api/ecr/queries"
import { CopyButton } from "@/components/copy-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { errorMessage, formatDate } from "@/lib/format"
import { DeleteRepositoryButton } from "./delete-repository-button"
import { accountOf } from "./documents"
import { Images } from "./images"
import { LifecyclePolicy } from "./lifecycle-policy"
import { PushCommands } from "./push-commands"
import { RepositoryPolicy } from "./repository-policy"
import { RepositorySettings } from "./settings"

/** One repository: its details, images, push commands, lifecycle policy and repository policy. */
export function RepositoryPage() {
  const instance = useHealthyInstance()
  const { repository } = useParams({ from: "/ecr/$repository" })
  const navigate = useNavigate()
  const openRepositories = () => navigate({ to: "/ecr" })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="repository-title">
      <PageBreadcrumb
        crumbs={[{ label: "ECR", onOpen: openRepositories }, { label: repository }]}
      />
      {instance ? (
        <RepositoryView instance={instance} repository={repository} onDeleted={openRepositories} />
      ) : (
        <h1 id="repository-title" className="font-heading text-lg font-medium">
          {repository}
        </h1>
      )}
    </section>
  )
}

function RepositoryView({
  instance,
  repository,
  onDeleted,
}: {
  instance: string
  repository: string
  onDeleted: () => void
}) {
  const details = useEcrRepository(instance, repository)

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open repository {repository}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 id="repository-title" className="font-heading text-lg font-medium break-all">
            {repository}
          </h1>
          <div className="flex min-w-0 items-center gap-1">
            <p className="font-mono text-xs break-all text-muted-foreground">{details.data.uri}</p>
            <CopyButton text={details.data.uri} what="repository URI" />
          </div>
        </div>
        <DeleteRepositoryButton instance={instance} repository={repository} onDeleted={onDeleted} />
      </div>
      <Details repository={details.data} />
      <Tabs defaultValue="images">
        <TabsList aria-label="Repository">
          <TabsTrigger value="images">Images</TabsTrigger>
          <TabsTrigger value="settings">Settings</TabsTrigger>
          <TabsTrigger value="lifecycle">Lifecycle policy</TabsTrigger>
          <TabsTrigger value="permissions">Permissions</TabsTrigger>
        </TabsList>
        <TabsContent value="images" className="flex flex-col gap-6 pt-3">
          <Images instance={instance} repository={repository} uri={details.data.uri} />
          <PushCommands repository={repository} />
        </TabsContent>
        <TabsContent value="settings" className="pt-3">
          <RepositorySettings instance={instance} repository={details.data} />
        </TabsContent>
        <TabsContent value="lifecycle" className="pt-3">
          <LifecyclePolicy instance={instance} repository={repository} />
        </TabsContent>
        <TabsContent value="permissions" className="pt-3">
          <RepositoryPolicy
            instance={instance}
            repository={repository}
            account={accountOf(details.data.arn)}
          />
        </TabsContent>
      </Tabs>
    </div>
  )
}

function Details({ repository }: { repository: EcrRepository }) {
  const kms = repository.encryptionType === "KMS"
  const rows = [
    { label: "URI", value: repository.uri },
    { label: "ARN", value: repository.arn },
    { label: "Tag mutability", value: repository.tagMutability },
    { label: "Scan on push", value: repository.scanOnPush ? "On" : "Off" },
    {
      label: "Encryption",
      value: kms ? `KMS ${repository.kmsKey ?? "(AWS managed key)"}` : repository.encryptionType,
    },
    { label: "Created", value: formatDate(repository.created) },
  ]
  return (
    <section aria-labelledby="details-title" className="flex flex-col gap-3">
      <h2 id="details-title" className="font-heading font-medium">
        Details
      </h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="contents">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="min-w-0 break-words">{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
