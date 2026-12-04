import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { EngineError, services } from "@/api/client"
import { keys } from "@/api/queries"
import type { Output, SettingSpec } from "./specs"

/** A setting as read: its output, or unset when S3 answered that it has none. */
export type SettingState = { set: true; output: Output } | { set: false }

/**
 * S3 answers 404 with a code of its own (NoSuchCORSConfiguration,
 * NoSuchTagSet, …) for a setting a bucket doesn't have. Any 404 but a missing
 * bucket means that.
 */
function unset(err: unknown): boolean {
  return err instanceof EngineError && err.kind === "notFound" && err.code !== "NoSuchBucket"
}

const settingKey = (instance: string, bucket: string, spec: SettingSpec) =>
  [...keys.bucket(instance, bucket), "settings", spec.id] as const

/** Reads one setting of a bucket. */
export function useSetting(instance: string, bucket: string, spec: SettingSpec) {
  return useQuery({
    queryKey: settingKey(instance, bucket, spec),
    queryFn: async (): Promise<SettingState> => {
      try {
        const result = await services.call(instance, "s3", spec.get, { Bucket: bucket })
        return { set: true, output: (result.output ?? {}) as Output }
      } catch (err) {
        if (unset(err)) return { set: false }
        throw err
      }
    },
  })
}

/**
 * Sets and removes one setting. Each refetches it, and the service's coverage,
 * since a 501 lowers a level.
 */
export function useSettingChanges(instance: string, bucket: string, spec: SettingSpec) {
  const qc = useQueryClient()
  const settled = () => {
    void qc.invalidateQueries({ queryKey: settingKey(instance, bucket, spec) })
    void qc.invalidateQueries({ queryKey: keys.services(instance) })
  }
  const save = useMutation({
    mutationFn: (input: object) =>
      services.call(instance, "s3", spec.put, { Bucket: bucket, ...input }),
    onSettled: settled,
  })
  const remove = useMutation({
    mutationFn: (input: object | undefined) => {
      if (!spec.remove) throw new Error(`S3 can't remove ${spec.title}`)
      return services.call(instance, "s3", spec.remove, { Bucket: bucket, ...input })
    },
    onSettled: settled,
  })
  return { save, remove }
}
