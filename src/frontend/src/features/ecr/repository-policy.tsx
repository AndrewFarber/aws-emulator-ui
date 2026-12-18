import { SaveIcon, Trash2Icon } from "lucide-react"
import { useState } from "react"

import {
  useDeleteEcrRepositoryPolicy,
  useEcrRepositoryPolicy,
  useSetEcrRepositoryPolicy,
} from "@/api/ecr/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { prettyJson, repositoryPolicyProblem, starterRepositoryPolicy } from "./documents"
import { JsonDocumentField } from "./json-document-field"

/** A repository's policy: who else may push or pull. Edit, save or delete it. */
export function RepositoryPolicy({
  instance,
  repository,
  account,
}: {
  instance: string
  repository: string
  /** The repository's account, for the starter policy. */
  account: string
}) {
  const policy = useEcrRepositoryPolicy(instance, repository)

  let body: React.ReactNode
  if (policy.isPending) {
    body = <Skeleton className="h-48" />
  } else if (policy.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read the repository policy</AlertTitle>
        <AlertDescription>{errorMessage(policy.error)}</AlertDescription>
      </Alert>
    )
  } else {
    // Keyed by the saved text, so the editor starts over from each saved version.
    body = (
      <RepositoryPolicyEditor
        key={policy.data ?? ""}
        instance={instance}
        repository={repository}
        saved={policy.data}
        starter={starterRepositoryPolicy(account)}
      />
    )
  }

  return (
    <section aria-labelledby="repository-policy-title" className="flex flex-col gap-3">
      <h2 id="repository-policy-title" className="font-heading font-medium">
        Repository policy
      </h2>
      {body}
    </section>
  )
}

function RepositoryPolicyEditor({
  instance,
  repository,
  saved,
  starter,
}: {
  instance: string
  repository: string
  /** The repository's policy, or null when it has none. */
  saved: string | null
  starter: string
}) {
  const [draft, setDraft] = useState(saved ? prettyJson(saved) : starter)
  const set = useSetEcrRepositoryPolicy(instance, repository)
  const problem = repositoryPolicyProblem(draft)

  async function save() {
    try {
      await set.mutateAsync(draft)
    } catch {
      return // shown under the editor
    }
    toast.success(`Saved the repository policy of ${repository}`)
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        {saved
          ? "The repository's policy. Editing here changes nothing until you save."
          : "No repository policy yet. The starter below lets this account's principals pull images."}
      </p>
      <JsonDocumentField
        id="ecr-repository-policy"
        label="Repository policy"
        value={draft}
        onChange={setDraft}
        problem={problem}
      />
      <div className="flex flex-wrap gap-2">
        <Button disabled={problem !== undefined || set.isPending} onClick={save}>
          <SaveIcon data-icon="inline-start" />
          {set.isPending ? "Saving…" : "Save repository policy"}
        </Button>
        {saved !== null && (
          <DeleteRepositoryPolicyButton instance={instance} repository={repository} />
        )}
      </div>
      {set.isError && <FieldError>{errorMessage(set.error)}</FieldError>}
    </div>
  )
}

function DeleteRepositoryPolicyButton({
  instance,
  repository,
}: {
  instance: string
  repository: string
}) {
  const remove = useDeleteEcrRepositoryPolicy(instance, repository)
  return (
    <ConfirmButton
      trigger={<Button variant="outline" />}
      title={`Delete the repository policy of ${repository}?`}
      description="Principals it let in lose that access."
      confirmLabel="Delete"
      agentConfirm={`Deletes the repository policy of repository ${repository}`}
      done={`Deleted the repository policy of ${repository}`}
      failed="Couldn't delete the repository policy"
      onConfirm={() => remove.mutateAsync()}
    >
      <Trash2Icon data-icon="inline-start" />
      Delete repository policy
    </ConfirmButton>
  )
}
