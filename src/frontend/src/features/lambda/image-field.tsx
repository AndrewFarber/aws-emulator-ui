import { useId, useState } from "react"
import type { EcrRepository } from "@/api/ecr/client"
import { useEcrImages, useEcrRepositories } from "@/api/ecr/queries"
import type { RegionParams } from "@/api/types"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

/**
 * A container image URI: picked from the instance's ECR repositories and their
 * tagged images, or typed.
 */
export function ImageField({
  where,
  value,
  onChange,
}: {
  where: RegionParams
  value: string
  onChange: (imageUri: string) => void
}) {
  const id = useId()
  const repositories = useEcrRepositories(where)
  const [repository, setRepository] = useState<EcrRepository | undefined>()

  function onRepositoryChange(name: string) {
    setRepository(repositories.data?.find((r) => r.name === name))
  }

  return (
    <div className="grid gap-4">
      {repositories.data && repositories.data.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2">
          <Field>
            <FieldLabel>ECR repository</FieldLabel>
            <Select
              value={repository?.name ?? ""}
              onValueChange={(next) => onRepositoryChange((next as string | null) ?? "")}
            >
              <SelectTrigger aria-label="ECR repository" className="w-full">
                <SelectValue placeholder="Pick a repository" />
              </SelectTrigger>
              <SelectContent>
                {repositories.data.map((r) => (
                  <SelectItem key={r.name} value={r.name} label={r.name}>
                    {r.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {repository && (
            <ImageTagSelect
              where={where}
              repository={repository}
              value={value}
              onChange={onChange}
            />
          )}
        </div>
      )}
      <Field>
        <FieldLabel htmlFor={id}>Image URI</FieldLabel>
        <Input
          id={id}
          autoComplete="off"
          spellCheck={false}
          required
          placeholder="000000000000.dkr.ecr.us-east-1.localhost/repository:tag"
          value={value}
          onValueChange={(next) => onChange(next)}
        />
        <FieldDescription>
          The image must exist in this instance's ECR. AWS Emulator stores a container image
          function but can't invoke it: it runs only Python and Node.js .zip code, and doesn't use
          Docker.
        </FieldDescription>
      </Field>
    </div>
  )
}

/** Picks one tagged image of a repository, as repository-uri:tag. */
function ImageTagSelect({
  where,
  repository,
  value,
  onChange,
}: {
  where: RegionParams
  repository: EcrRepository
  value: string
  onChange: (imageUri: string) => void
}) {
  const images = useEcrImages(where, repository.name)
  const tags = (images.data ?? []).flatMap((image) => image.tags)
  const uris = tags.map((tag) => `${repository.uri}:${tag}`)
  let placeholder = "Pick an image"
  if (images.isPending) placeholder = "Loading…"
  else if (uris.length === 0) placeholder = "No tagged images"

  return (
    <Field>
      <FieldLabel>Image</FieldLabel>
      <Select
        items={tags.map((tag, i) => ({ value: uris[i], label: tag }))}
        value={uris.includes(value) ? value : ""}
        disabled={uris.length === 0}
        onValueChange={(next) => onChange((next as string | null) ?? "")}
      >
        <SelectTrigger aria-label="Image tag" className="w-full">
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {tags.map((tag, i) => (
            <SelectItem key={tag} value={uris[i]} label={tag}>
              {tag}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}
