// ECR: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { Pair } from "@/components/pairs"
import { type EcrNewRepository, ecr } from "./client"

const ecrKeys = {
  all: (instance: string) => ["ecr", instance] as const,
  repositories: (instance: string) => ["ecr", instance, "repositories"] as const,
  repository: (instance: string, repository: string) =>
    ["ecr", instance, "repository", repository] as const,
  images: (instance: string, repository: string) =>
    ["ecr", instance, "repository", repository, "images"] as const,
  lifecyclePolicy: (instance: string, repository: string) =>
    ["ecr", instance, "repository", repository, "lifecycle-policy"] as const,
  lifecyclePreview: (instance: string, repository: string) =>
    ["ecr", instance, "repository", repository, "lifecycle-preview"] as const,
  repositoryPolicy: (instance: string, repository: string) =>
    ["ecr", instance, "repository", repository, "policy"] as const,
}

/** Every repository on an instance. */
export function useEcrRepositories(instance: string) {
  return useQuery({
    queryKey: ecrKeys.repositories(instance),
    queryFn: () => ecr.listRepositories(instance),
  })
}

/** One repository, by name. */
export function useEcrRepository(instance: string, repository: string) {
  return useQuery({
    queryKey: ecrKeys.repository(instance, repository),
    queryFn: () => ecr.getRepository(instance, repository),
  })
}

/** Creates a repository. */
export function useCreateEcrRepository(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (repository: EcrNewRepository) => ecr.createRepository(instance, repository),
    onSettled: () => qc.invalidateQueries({ queryKey: ecrKeys.repositories(instance) }),
  })
}

/** Deletes a repository, and with force its images. Only the list is refetched. */
export function useDeleteEcrRepository(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ repository, force }: { repository: string; force: boolean }) =>
      ecr.deleteRepository(instance, repository, force),
    onSettled: () => qc.invalidateQueries({ queryKey: ecrKeys.repositories(instance) }),
  })
}

/** Every image in a repository. */
export function useEcrImages(instance: string, repository: string) {
  return useQuery({
    queryKey: ecrKeys.images(instance, repository),
    queryFn: () => ecr.listImages(instance, repository),
  })
}

/** Deletes one image by digest, with its tags. */
export function useDeleteEcrImage(instance: string, repository: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (digest: string) => ecr.deleteImage(instance, repository, digest),
    onSettled: () => qc.invalidateQueries({ queryKey: ecrKeys.images(instance, repository) }),
  })
}

/** Pushes the tiny test image under a tag, through ECR's layer upload API. */
export function usePushEcrTestImage(instance: string, repository: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (tag: string) => ecr.pushTestImage(instance, repository, tag),
    onSettled: () => qc.invalidateQueries({ queryKey: ecrKeys.images(instance, repository) }),
  })
}

/** A repository's lifecycle policy; null when it has none. */
export function useEcrLifecyclePolicy(instance: string, repository: string) {
  return useQuery({
    queryKey: ecrKeys.lifecyclePolicy(instance, repository),
    queryFn: () => ecr.getLifecyclePolicy(instance, repository),
  })
}

/** Creates or replaces a repository's lifecycle policy. */
export function usePutEcrLifecyclePolicy(instance: string, repository: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (text: string) => ecr.putLifecyclePolicy(instance, repository, text),
    onSettled: () =>
      qc.invalidateQueries({ queryKey: ecrKeys.lifecyclePolicy(instance, repository) }),
  })
}

/** Removes a repository's lifecycle policy. */
export function useDeleteEcrLifecyclePolicy(instance: string, repository: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => ecr.deleteLifecyclePolicy(instance, repository),
    onSettled: () =>
      qc.invalidateQueries({ queryKey: ecrKeys.lifecyclePolicy(instance, repository) }),
  })
}

/** The latest lifecycle policy preview; polled each second while ECR is still evaluating it. */
export function useEcrLifecyclePreview(instance: string, repository: string) {
  return useQuery({
    queryKey: ecrKeys.lifecyclePreview(instance, repository),
    queryFn: () => ecr.getLifecyclePreview(instance, repository),
    refetchInterval: (q) => (q.state.data?.status === "IN_PROGRESS" ? 1_000 : false),
  })
}

/** Starts a lifecycle policy preview of a policy text; deletes nothing. */
export function useStartEcrLifecyclePreview(instance: string, repository: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (text: string) => ecr.startLifecyclePreview(instance, repository, text),
    onSettled: () =>
      qc.invalidateQueries({ queryKey: ecrKeys.lifecyclePreview(instance, repository) }),
  })
}

/** A repository's policy document; null when it has none. */
export function useEcrRepositoryPolicy(instance: string, repository: string) {
  return useQuery({
    queryKey: ecrKeys.repositoryPolicy(instance, repository),
    queryFn: () => ecr.getRepositoryPolicy(instance, repository),
  })
}

/** Creates or replaces a repository's policy. */
export function useSetEcrRepositoryPolicy(instance: string, repository: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (text: string) => ecr.setRepositoryPolicy(instance, repository, text),
    onSettled: () =>
      qc.invalidateQueries({ queryKey: ecrKeys.repositoryPolicy(instance, repository) }),
  })
}

/** Removes a repository's policy. */
export function useDeleteEcrRepositoryPolicy(instance: string, repository: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => ecr.deleteRepositoryPolicy(instance, repository),
    onSettled: () =>
      qc.invalidateQueries({ queryKey: ecrKeys.repositoryPolicy(instance, repository) }),
  })
}

/** An image's manifest, read when its row opens. */
export function useEcrManifest(instance: string, repository: string, digest: string) {
  return useQuery({
    queryKey: [...ecrKeys.images(instance, repository), "manifest", digest],
    queryFn: () => ecr.getManifest(instance, repository, digest),
  })
}

/** Changes to a repository's images refresh its images. */
function useEcrImagesMutation<T, R>(
  instance: string,
  repository: string,
  mutationFn: (variables: T) => Promise<R>,
) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: ecrKeys.images(instance, repository) }),
  })
}

export function useAddEcrTag(instance: string, repository: string) {
  return useEcrImagesMutation(
    instance,
    repository,
    ({ digest, tag }: { digest: string; tag: string }) =>
      ecr.addTag(instance, repository, digest, tag),
  )
}

export function useRemoveEcrTag(instance: string, repository: string) {
  return useEcrImagesMutation(instance, repository, (tag: string) =>
    ecr.removeTag(instance, repository, tag),
  )
}

export function useDeleteEcrImages(instance: string, repository: string) {
  return useEcrImagesMutation(instance, repository, (digests: string[]) =>
    ecr.deleteImages(instance, repository, digests),
  )
}

/** Changes to a repository's settings refresh it and the list. */
function useEcrRepositoryMutation<T, R>(
  instance: string,
  mutationFn: (variables: T) => Promise<R>,
) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: ecrKeys.all(instance) }),
  })
}

export function useSetEcrTagMutability(instance: string, repository: string) {
  return useEcrRepositoryMutation(
    instance,
    ({
      mutability,
      filters,
    }: {
      mutability: string
      filters: { filterType: "WILDCARD"; filter: string }[]
    }) => ecr.setTagMutability(instance, repository, mutability, filters),
  )
}

export function useSetEcrScanOnPush(instance: string, repository: string) {
  return useEcrRepositoryMutation(instance, (scanOnPush: boolean) =>
    ecr.setScanOnPush(instance, repository, scanOnPush),
  )
}

export function useEcrTags(instance: string, arn: string) {
  return useQuery({
    queryKey: [...ecrKeys.all(instance), "tags", arn],
    queryFn: () => ecr.listTags(instance, arn),
  })
}

export function useSaveEcrTags(instance: string, arn: string) {
  return useEcrRepositoryMutation(instance, ({ saved, next }: { saved: Pair[]; next: Pair[] }) =>
    ecr.saveTags(instance, arn, saved, next),
  )
}
