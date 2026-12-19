import { EyeIcon, SaveIcon, Trash2Icon } from "lucide-react"
import { useState } from "react"

import type { EcrLifecyclePolicy } from "@/api/ecr/client"
import {
  useDeleteEcrLifecyclePolicy,
  useEcrLifecyclePolicy,
  useEcrLifecyclePreview,
  usePutEcrLifecyclePolicy,
  useStartEcrLifecyclePreview,
} from "@/api/ecr/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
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
import { lifecyclePolicyProblem, prettyJson, starterLifecyclePolicy } from "./documents"
import { lifecycleRules } from "./image-refs"
import { JsonDocumentField } from "./json-document-field"

/** A repository's lifecycle policy: edit, save, preview or delete it. */
export function LifecyclePolicy({
  instance,
  repository,
}: {
  instance: string
  repository: string
}) {
  const policy = useEcrLifecyclePolicy(instance, repository)

  let body: React.ReactNode
  if (policy.isPending) {
    body = <Skeleton className="h-48" />
  } else if (policy.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read the lifecycle policy</AlertTitle>
        <AlertDescription>{errorMessage(policy.error)}</AlertDescription>
      </Alert>
    )
  } else {
    // Keyed by the saved text, so the editor starts over from each saved version.
    body = (
      <LifecycleEditor
        key={policy.data?.text ?? ""}
        instance={instance}
        repository={repository}
        saved={policy.data}
      />
    )
  }

  return (
    <section aria-labelledby="lifecycle-title" className="flex flex-col gap-3">
      <h2 id="lifecycle-title" className="font-heading font-medium">
        Lifecycle policy
      </h2>
      {body}
    </section>
  )
}

function LifecycleEditor({
  instance,
  repository,
  saved,
}: {
  instance: string
  repository: string
  /** The repository's policy, or null when it has none. */
  saved: EcrLifecyclePolicy | null
}) {
  const [draft, setDraft] = useState(saved ? prettyJson(saved.text) : starterLifecyclePolicy)
  const put = usePutEcrLifecyclePolicy(instance, repository)
  const startPreview = useStartEcrLifecyclePreview(instance, repository)
  const problem = lifecyclePolicyProblem(draft)

  async function save() {
    try {
      await put.mutateAsync(draft)
    } catch {
      return // shown under the editor
    }
    toast.success(`Saved the lifecycle policy of ${repository}`)
  }

  async function preview() {
    try {
      await startPreview.mutateAsync(draft)
    } catch {
      // shown under the editor
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        {saved
          ? "The repository's policy. ECR runs it about once a day; editing here changes nothing until you save."
          : "No lifecycle policy yet. The starter below expires untagged images older than 14 days."}
      </p>
      <JsonDocumentField
        id="ecr-lifecycle-policy"
        label="Lifecycle policy"
        value={draft}
        onChange={setDraft}
        problem={problem}
      />
      <RulesInWords text={draft} />
      <div className="flex flex-wrap gap-2">
        <Button disabled={problem !== undefined || put.isPending} onClick={save}>
          <SaveIcon data-icon="inline-start" />
          {put.isPending ? "Saving…" : "Save lifecycle policy"}
        </Button>
        <Button
          variant="outline"
          disabled={problem !== undefined || startPreview.isPending}
          onClick={preview}
        >
          <EyeIcon data-icon="inline-start" />
          Preview
        </Button>
        {saved && <DeleteLifecyclePolicyButton instance={instance} repository={repository} />}
      </div>
      {put.isError && <FieldError>{errorMessage(put.error)}</FieldError>}
      {startPreview.isError && <FieldError>{errorMessage(startPreview.error)}</FieldError>}
      <LifecyclePreview instance={instance} repository={repository} />
    </div>
  )
}

function DeleteLifecyclePolicyButton({
  instance,
  repository,
}: {
  instance: string
  repository: string
}) {
  const remove = useDeleteEcrLifecyclePolicy(instance, repository)
  return (
    <ConfirmButton
      trigger={<Button variant="outline" />}
      title={`Delete the lifecycle policy of ${repository}?`}
      description="The repository keeps its images; nothing expires them any more."
      confirmLabel="Delete"
      agentConfirm={`Deletes the lifecycle policy of repository ${repository}`}
      done={`Deleted the lifecycle policy of ${repository}`}
      failed="Couldn't delete the lifecycle policy"
      onConfirm={() => remove.mutateAsync()}
    >
      <Trash2Icon data-icon="inline-start" />
      Delete lifecycle policy
    </ConfirmButton>
  )
}

/** The latest preview: which images the previewed policy would expire now. */
function LifecyclePreview({ instance, repository }: { instance: string; repository: string }) {
  const preview = useEcrLifecyclePreview(instance, repository)

  if (preview.isPending || preview.data === null) return null
  if (preview.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read the preview</AlertTitle>
        <AlertDescription>{errorMessage(preview.error)}</AlertDescription>
      </Alert>
    )
  }
  const { status, expiringCount, results } = preview.data
  if (status === "IN_PROGRESS") {
    return <p className="text-sm text-muted-foreground">Preview in progress…</p>
  }
  if (status !== "COMPLETE") {
    return <p className="text-sm text-muted-foreground">Preview status: {status}</p>
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border p-3">
      <p className="text-sm">
        Preview: {expiringCount === 0 ? "no images" : `${expiringCount} image(s)`} would expire now.
        Nothing was deleted.
      </p>
      {results.length > 0 && (
        <Table aria-label="Lifecycle preview">
          <TableHeader>
            <TableRow>
              <TableHead>Tags</TableHead>
              <TableHead>Digest</TableHead>
              <TableHead>Pushed</TableHead>
              <TableHead>Rule</TableHead>
              <TableHead>Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {results.map((r) => (
              <TableRow key={r.digest}>
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    {r.tags.length === 0 && <span className="text-muted-foreground">untagged</span>}
                    {r.tags.map((tag) => (
                      <Badge key={tag} variant="secondary">
                        {tag}
                      </Badge>
                    ))}
                  </div>
                </TableCell>
                <TableCell className="font-mono text-xs break-all">{r.digest}</TableCell>
                <TableCell>{formatDate(r.pushedAt)}</TableCell>
                <TableCell>{r.rulePriority}</TableCell>
                <TableCell>{r.action}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}

/** The draft's rules in words, by priority: which images each selects, and when it expires them. */
function RulesInWords({ text }: { text: string }) {
  const rules = lifecycleRules(text)
  if (rules.length === 0) return null
  return (
    <ol aria-label="Rules in words" className="flex flex-col gap-1 text-sm">
      {rules.map((rule) => (
        <li key={rule.priority}>
          <span className="font-medium">{rule.priority}.</span>{" "}
          {rule.description && `${rule.description}: `}
          expire {rule.selects}
          {rule.when && ` ${rule.when}`}
        </li>
      ))}
    </ol>
  )
}
