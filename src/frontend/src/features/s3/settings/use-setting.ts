import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { EngineError, services } from "@/api/client"
import { s3Keys } from "@/api/s3/queries"
import type { RegionParams } from "@/api/types"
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

const settingKey = (where: RegionParams, bucket: string, spec: SettingSpec) =>
  [...s3Keys.bucket(where, bucket), "settings", spec.id] as const

/** Reads one setting of a bucket. */
export function useSetting(where: RegionParams, bucket: string, spec: SettingSpec) {
  return useQuery({
    queryKey: settingKey(where, bucket, spec),
    queryFn: async (): Promise<SettingState> => {
      try {
        const result = await services.call(where, "s3", spec.get, { Bucket: bucket })
        return { set: true, output: (result.output ?? {}) as Output }
      } catch (err) {
        if (unset(err)) return { set: false }
        throw err
      }
    },
  })
}

/** Sets and removes one setting; each refetches it. */
export function useSettingChanges(where: RegionParams, bucket: string, spec: SettingSpec) {
  const qc = useQueryClient()
  const settled = () => {
    void qc.invalidateQueries({ queryKey: settingKey(where, bucket, spec) })
  }
  const save = useMutation({
    mutationFn: (input: object) =>
      services.call(where, "s3", spec.put, { Bucket: bucket, ...input }),
    onSettled: settled,
  })
  const remove = useMutation({
    mutationFn: (input: object | undefined) => {
      if (!spec.remove) throw new Error(`S3 can't remove ${spec.title}`)
      return services.call(where, "s3", spec.remove, { Bucket: bucket, ...input })
    },
    onSettled: settled,
  })
  return { save, remove }
}
