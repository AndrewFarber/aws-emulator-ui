// ECR: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import type { Pair } from "@/components/pairs"
import { useChange } from "../queries"
import { type EcrNewRepository, ecr } from "./client"

const ecrKeys = {
  all: (where: RegionParams) => ["ecr", where] as const,
  repositories: (where: RegionParams) => ["ecr", where, "repositories"] as const,
  repository: (where: RegionParams, repository: string) =>
    ["ecr", where, "repository", repository] as const,
  images: (where: RegionParams, repository: string) =>
    ["ecr", where, "repository", repository, "images"] as const,
  lifecyclePolicy: (where: RegionParams, repository: string) =>
    ["ecr", where, "repository", repository, "lifecycle-policy"] as const,
  lifecyclePreview: (where: RegionParams, repository: string) =>
    ["ecr", where, "repository", repository, "lifecycle-preview"] as const,
  repositoryPolicy: (where: RegionParams, repository: string) =>
    ["ecr", where, "repository", repository, "policy"] as const,
}

/** Every repository on an instance. */
export function useEcrRepositories(where: RegionParams) {
  return useQuery({
    queryKey: ecrKeys.repositories(where),
    queryFn: () => ecr.listRepositories(where),
  })
}

/** One repository, by name. */
export function useEcrRepository(where: RegionParams, repository: string) {
  return useQuery({
    queryKey: ecrKeys.repository(where, repository),
    queryFn: () => ecr.getRepository(where, repository),
  })
}

/** Creates a repository. */
export function useCreateEcrRepository(where: RegionParams) {
  return useChange(
    (repository: EcrNewRepository) => ecr.createRepository(where, repository),
    ecrKeys.repositories(where),
  )
}

/** Deletes a repository, and with force its images. Only the list is refetched. */
export function useDeleteEcrRepository(where: RegionParams) {
  return useChange(
    ({ repository, force }: { repository: string; force: boolean }) =>
      ecr.deleteRepository(where, repository, force),
    ecrKeys.repositories(where),
  )
}

/** Every image in a repository. */
export function useEcrImages(where: RegionParams, repository: string) {
  return useQuery({
    queryKey: ecrKeys.images(where, repository),
    queryFn: () => ecr.listImages(where, repository),
  })
}

/** Deletes one image by digest, with its tags. */
export function useDeleteEcrImage(where: RegionParams, repository: string) {
  return useChange(
    (digest: string) => ecr.deleteImage(where, repository, digest),
    ecrKeys.images(where, repository),
  )
}

/** Pushes the tiny test image under a tag, through ECR's layer upload API. */
export function usePushEcrTestImage(where: RegionParams, repository: string) {
  return useChange(
    (tag: string) => ecr.pushTestImage(where, repository, tag),
    ecrKeys.images(where, repository),
  )
}

/** A repository's lifecycle policy; null when it has none. */
export function useEcrLifecyclePolicy(where: RegionParams, repository: string) {
  return useQuery({
    queryKey: ecrKeys.lifecyclePolicy(where, repository),
    queryFn: () => ecr.getLifecyclePolicy(where, repository),
  })
}

/** Creates or replaces a repository's lifecycle policy. */
export function usePutEcrLifecyclePolicy(where: RegionParams, repository: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (text: string) => ecr.putLifecyclePolicy(where, repository, text),
    onSettled: () => qc.invalidateQueries({ queryKey: ecrKeys.lifecyclePolicy(where, repository) }),
  })
}

/** Removes a repository's lifecycle policy. */
export function useDeleteEcrLifecyclePolicy(where: RegionParams, repository: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => ecr.deleteLifecyclePolicy(where, repository),
    onSettled: () => qc.invalidateQueries({ queryKey: ecrKeys.lifecyclePolicy(where, repository) }),
  })
}

/** The latest lifecycle policy preview; polled each second while ECR is still evaluating it. */
export function useEcrLifecyclePreview(where: RegionParams, repository: string) {
  return useQuery({
    queryKey: ecrKeys.lifecyclePreview(where, repository),
    queryFn: () => ecr.getLifecyclePreview(where, repository),
    refetchInterval: (q) => (q.state.data?.status === "IN_PROGRESS" ? 1_000 : false),
  })
}

/** Starts a lifecycle policy preview of a policy text; deletes nothing. */
export function useStartEcrLifecyclePreview(where: RegionParams, repository: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (text: string) => ecr.startLifecyclePreview(where, repository, text),
    onSettled: () =>
      qc.invalidateQueries({ queryKey: ecrKeys.lifecyclePreview(where, repository) }),
  })
}

/** A repository's policy document; null when it has none. */
export function useEcrRepositoryPolicy(where: RegionParams, repository: string) {
  return useQuery({
    queryKey: ecrKeys.repositoryPolicy(where, repository),
    queryFn: () => ecr.getRepositoryPolicy(where, repository),
  })
}

/** Creates or replaces a repository's policy. */
export function useSetEcrRepositoryPolicy(where: RegionParams, repository: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (text: string) => ecr.setRepositoryPolicy(where, repository, text),
    onSettled: () =>
      qc.invalidateQueries({ queryKey: ecrKeys.repositoryPolicy(where, repository) }),
  })
}

/** Removes a repository's policy. */
export function useDeleteEcrRepositoryPolicy(where: RegionParams, repository: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => ecr.deleteRepositoryPolicy(where, repository),
    onSettled: () =>
      qc.invalidateQueries({ queryKey: ecrKeys.repositoryPolicy(where, repository) }),
  })
}

/** An image's manifest, read when its row opens. */
export function useEcrManifest(where: RegionParams, repository: string, digest: string) {
  return useQuery({
    queryKey: [...ecrKeys.images(where, repository), "manifest", digest],
    queryFn: () => ecr.getManifest(where, repository, digest),
  })
}

/** Changes to a repository's images refresh its images. */
function useEcrImagesMutation<T, R>(
  where: RegionParams,
  repository: string,
  mutationFn: (variables: T) => Promise<R>,
) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: ecrKeys.images(where, repository) }),
  })
}

export function useAddEcrTag(where: RegionParams, repository: string) {
  return useEcrImagesMutation(
    where,
    repository,
    ({ digest, tag }: { digest: string; tag: string }) =>
      ecr.addTag(where, repository, digest, tag),
  )
}

export function useRemoveEcrTag(where: RegionParams, repository: string) {
  return useEcrImagesMutation(where, repository, (tag: string) =>
    ecr.removeTag(where, repository, tag),
  )
}

export function useDeleteEcrImages(where: RegionParams, repository: string) {
  return useEcrImagesMutation(where, repository, (digests: string[]) =>
    ecr.deleteImages(where, repository, digests),
  )
}

export function useSetEcrTagMutability(where: RegionParams, repository: string) {
  return useChange(
    ({
      mutability,
      filters,
    }: {
      mutability: string
      filters: { filterType: "WILDCARD"; filter: string }[]
    }) => ecr.setTagMutability(where, repository, mutability, filters),
    ecrKeys.all(where),
  )
}

export function useSetEcrScanOnPush(where: RegionParams, repository: string) {
  return useChange(
    (scanOnPush: boolean) => ecr.setScanOnPush(where, repository, scanOnPush),
    ecrKeys.all(where),
  )
}

export function useEcrTags(where: RegionParams, arn: string) {
  return useQuery({
    queryKey: [...ecrKeys.all(where), "tags", arn],
    queryFn: () => ecr.listTags(where, arn),
  })
}

export function useSaveEcrTags(where: RegionParams, arn: string) {
  return useChange(
    ({ saved, next }: { saved: Pair[]; next: Pair[] }) => ecr.saveTags(where, arn, saved, next),
    ecrKeys.all(where),
  )
}
