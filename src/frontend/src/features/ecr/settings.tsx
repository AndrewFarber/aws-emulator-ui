import { PencilIcon } from "lucide-react"
import { useState } from "react"

import type { EcrRepository } from "@/api/ecr/client"
import {
  useEcrTags,
  useSaveEcrTags,
  useSetEcrScanOnPush,
  useSetEcrTagMutability,
} from "@/api/ecr/queries"
import { type Pair, pairsProblem } from "@/components/pairs"
import { PairsEditor } from "@/components/pairs-editor"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { exclusionFilters, mutabilityLabel, tagMutabilities, takesExclusions } from "./image-refs"

/** A repository's settings: tag mutability (with exclusions), scan on push, encryption, tags. */
export function RepositorySettings({
  instance,
  repository,
}: {
  instance: string
  repository: EcrRepository
}) {
  return (
    <div className="flex flex-col gap-6">
      <TagMutability instance={instance} repository={repository} />
      <ScanOnPush instance={instance} repository={repository} />
      <section aria-labelledby="ecr-encryption-title" className="flex flex-col gap-1 text-sm">
        <h3 id="ecr-encryption-title" className="font-medium">
          Encryption
        </h3>
        <p>
          {repository.encryptionType === "KMS"
            ? `KMS, key ${repository.kmsKey ?? "aws/ecr"}`
            : "AES-256 (S3-managed keys)"}
        </p>
        <p className="text-xs text-muted-foreground">Fixed once the repository exists.</p>
      </section>
      <RepositoryTags instance={instance} arn={repository.arn} />
    </div>
  )
}

function TagMutability({ instance, repository }: { instance: string; repository: EcrRepository }) {
  const [mutability, setMutability] = useState(repository.tagMutability)
  const [filters, setFilters] = useState(repository.exclusionFilters.join("\n"))
  const set = useSetEcrTagMutability(instance, repository.name)
  const needsFilters = takesExclusions(mutability)
  const missing = needsFilters && exclusionFilters(filters).length === 0
  const changed =
    mutability !== repository.tagMutability || filters !== repository.exclusionFilters.join("\n")

  async function save() {
    try {
      await set.mutateAsync({
        mutability,
        filters: needsFilters ? exclusionFilters(filters) : [],
      })
    } catch {
      return // shown below
    }
    toast.success(`Tags are ${mutabilityLabel(mutability).toLowerCase()}`)
  }

  return (
    <section aria-labelledby="ecr-mutability-title" className="flex flex-col gap-2">
      <h3 id="ecr-mutability-title" className="text-sm font-medium">
        Tag mutability
      </h3>
      <Select
        value={mutability}
        onValueChange={(next) => setMutability((next as string | null) ?? "MUTABLE")}
      >
        <SelectTrigger aria-label="Tag mutability" className="w-80">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {tagMutabilities.map((m) => (
            <SelectItem key={m} value={m} label={mutabilityLabel(m)}>
              {mutabilityLabel(m)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {needsFilters && (
        <Field data-invalid={missing ? true : undefined}>
          <FieldLabel htmlFor="ecr-exclusions">Exclusion filters</FieldLabel>
          <Textarea
            id="ecr-exclusions"
            spellCheck={false}
            className="min-h-16 max-w-md font-mono text-xs"
            placeholder="latest*"
            value={filters}
            onChange={(e) => setFilters(e.target.value)}
            aria-invalid={missing ? true : undefined}
          />
          <FieldDescription>
            {missing
              ? "At least one filter: one wildcard per line."
              : "Tags matching one of these behave the other way. One wildcard per line."}
          </FieldDescription>
        </Field>
      )}
      {set.isError && <FieldError>{errorMessage(set.error)}</FieldError>}
      <div>
        <Button
          variant="outline"
          disabled={!changed || missing || set.isPending}
          onClick={() => void save()}
        >
          {set.isPending ? "Saving…" : "Save tag mutability"}
        </Button>
      </div>
    </section>
  )
}

function ScanOnPush({ instance, repository }: { instance: string; repository: EcrRepository }) {
  const set = useSetEcrScanOnPush(instance, repository.name)
  async function onChange(next: boolean) {
    try {
      await set.mutateAsync(next)
    } catch (err) {
      toast.error("Couldn't change scan on push", { description: errorMessage(err) })
      return
    }
    toast.success(next ? "Scan on push is on" : "Scan on push is off")
  }
  return (
    <section aria-labelledby="ecr-scan-title" className="flex flex-col gap-1 text-sm">
      <h3 id="ecr-scan-title" className="font-medium">
        Scanning
      </h3>
      <div className="flex items-center gap-3">
        <Switch
          aria-label="Scan on push"
          checked={repository.scanOnPush}
          disabled={set.isPending}
          onCheckedChange={(next) => void onChange(next)}
        />
        <span>Scan on push</span>
      </div>
      <p className="text-xs text-muted-foreground">
        This instance marks every scan FAILED and produces no findings.
      </p>
    </section>
  )
}

function RepositoryTags({ instance, arn }: { instance: string; arn: string }) {
  const tags = useEcrTags(instance, arn)
  const save = useSaveEcrTags(instance, arn)
  const [editing, setEditing] = useState<Pair[]>()
  const problem = editing && editing.length > 0 ? pairsProblem(editing) : undefined

  async function onSave() {
    if (!editing || !tags.data) return
    try {
      await save.mutateAsync({ saved: tags.data, next: editing })
    } catch (err) {
      toast.error("Couldn't save the tags", { description: errorMessage(err) })
      return
    }
    toast.success("Saved the tags")
    setEditing(undefined)
  }

  return (
    <section aria-labelledby="ecr-tags-title" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 id="ecr-tags-title" className="text-sm font-medium">
          Tags
        </h3>
        {editing === undefined ? (
          <Button
            variant="outline"
            size="sm"
            disabled={!tags.data}
            onClick={() => setEditing(tags.data)}
          >
            <PencilIcon data-icon="inline-start" />
            Edit tags
          </Button>
        ) : (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setEditing(undefined)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={problem !== undefined || save.isPending}
              onClick={() => void onSave()}
            >
              {save.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        )}
      </div>
      {tags.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn&apos;t list tags</AlertTitle>
          <AlertDescription>{errorMessage(tags.error)}</AlertDescription>
        </Alert>
      )}
      {editing !== undefined ? (
        <>
          <PairsEditor pairs={editing} onChange={setEditing} what="tag" />
          {problem && <p className="text-sm text-destructive">{problem}</p>}
        </>
      ) : tags.data?.length === 0 ? (
        <p className="text-sm text-muted-foreground">No tags.</p>
      ) : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
          {tags.data?.map((tag) => (
            <div key={tag.key} className="contents">
              <dt className="font-mono text-xs">{tag.key}</dt>
              <dd className="font-mono text-xs break-all">{tag.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}
