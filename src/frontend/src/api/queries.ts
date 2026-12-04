import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import {
  engine,
  eventBridge,
  type KeySpec,
  type KeyUsage,
  kms,
  logs,
  type ParameterType,
  type Rule,
  type SecretDeletion,
  s3,
  secretsManager,
  services,
  sns,
  sqs,
  ssm,
  targetId,
} from "./client"
import type { InstanceStatus } from "./types"

export const keys = {
  instances: ["instances"] as const,
  hello: ["hello"] as const,
  services: (instance: string) => ["services", instance] as const,
  serviceList: (instance: string) => ["services", instance, "list"] as const,
  service: (instance: string, service: string) => ["services", instance, service] as const,
  schemas: (instance: string, service: string, ids: string[]) =>
    ["services", instance, service, "schemas", ...ids] as const,
  buckets: (instance: string) => ["s3", instance, "buckets"] as const,
  bucket: (instance: string, bucket: string) => ["s3", instance, "objects", bucket] as const,
  objects: (instance: string, bucket: string, prefix: string) =>
    ["s3", instance, "objects", bucket, prefix] as const,
}

/** Whether an instance's process is changing state, so status should poll fast. */
function changing(instance: InstanceStatus): boolean {
  const state = instance.process?.state
  return state === "starting" || state === "stopping"
}

/** Every instance the engine knows, polled: fast while one is starting or stopping. */
export function useInstances() {
  return useQuery({
    queryKey: keys.instances,
    queryFn: engine.listInstances,
    refetchInterval: (q) => (q.state.data?.some(changing) ? 500 : 5_000),
  })
}

/** What the engine offers: its products, and whether each can be started here. */
export function useHello() {
  return useQuery({
    queryKey: keys.hello,
    queryFn: engine.hello,
    staleTime: Number.POSITIVE_INFINITY,
  })
}

export function useStartInstance() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ product, port }: { product: string; port: number }) =>
      engine.startInstance(product, port),
    onSettled: () => qc.invalidateQueries({ queryKey: keys.instances }),
  })
}

export function useStopInstance() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: engine.stopInstance,
    onSettled: () => qc.invalidateQueries({ queryKey: keys.instances }),
  })
}

export function useForgetInstance() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: engine.forgetInstance,
    onSettled: () => qc.invalidateQueries({ queryKey: keys.instances }),
  })
}

export function useBuckets(instance: string) {
  return useQuery({
    queryKey: keys.buckets(instance),
    queryFn: () => s3.listBuckets(instance),
  })
}

export function useObjects(instance: string, bucket: string, prefix: string) {
  return useInfiniteQuery({
    queryKey: keys.objects(instance, bucket, prefix),
    queryFn: ({ pageParam }) => s3.listObjects(instance, bucket, prefix, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextToken,
  })
}

export function useCreateBucket(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (bucket: string) => s3.createBucket(instance, bucket),
    onSettled: () => qc.invalidateQueries({ queryKey: keys.buckets(instance) }),
  })
}

export function useDeleteBucket(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (bucket: string) => s3.deleteBucket(instance, bucket),
    onSettled: () => qc.invalidateQueries({ queryKey: keys.buckets(instance) }),
  })
}

export function useUpload(instance: string, bucket: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ key, file }: { key: string; file: File }) =>
      s3.upload(instance, bucket, key, file),
    onSettled: () => qc.invalidateQueries({ queryKey: keys.bucket(instance, bucket) }),
  })
}

export function useDeleteObject(instance: string, bucket: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (key: string) => s3.deleteObject(instance, bucket, key),
    onSettled: () => qc.invalidateQueries({ queryKey: keys.bucket(instance, bucket) }),
  })
}

/** Each service's coverage counts, for the instance's release. */
export function useServices(instance: string) {
  return useQuery({
    queryKey: keys.serviceList(instance),
    queryFn: () => services.list(instance),
  })
}

/** Every operation of a service, with its coverage and docs. */
export function useServiceDescription(instance: string, service: string) {
  return useQuery({
    queryKey: keys.service(instance, service),
    queryFn: () => services.describe(instance, service),
  })
}

/** Schemas from the instance's release, with every schema they reach. */
export function useSchemas(instance: string, service: string, ids: string[]) {
  return useQuery({
    queryKey: keys.schemas(instance, service, ids),
    queryFn: () => services.schemas(instance, service, ids),
    enabled: ids.length > 0,
    staleTime: Number.POSITIVE_INFINITY,
  })
}

/**
 * Calls an operation. A 501 lowers the operation's level, so coverage is
 * refetched after every call.
 */
export function useCallOperation(instance: string, service: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ operation, input }: { operation: string; input: unknown }) =>
      services.call(instance, service, operation, input),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: keys.serviceList(instance) })
      void qc.invalidateQueries({ queryKey: keys.service(instance, service), exact: true })
    },
  })
}

// --- SQS ------------------------------------------------------------------

const sqsKeys = {
  all: (instance: string) => ["sqs", instance] as const,
  queues: (instance: string) => ["sqs", instance, "queues"] as const,
  queue: (instance: string, name: string) => ["sqs", instance, "queue", name] as const,
}

export function useQueues(instance: string) {
  return useQuery({ queryKey: sqsKeys.queues(instance), queryFn: () => sqs.listQueues(instance) })
}

/** A queue's URL and details, by name; polled, since messages come and go. */
export function useQueue(instance: string, name: string) {
  return useQuery({
    queryKey: sqsKeys.queue(instance, name),
    queryFn: async () => {
      const url = await sqs.queueUrl(instance, name)
      return { url, ...(await sqs.details(instance, url)) }
    },
    refetchInterval: 5_000,
  })
}

/** Any change to a queue refreshes every queue view of the instance. */
function useSqsMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: sqsKeys.all(instance) }),
  })
}

export function useCreateQueue(instance: string) {
  return useSqsMutation(instance, ({ name, fifo }: { name: string; fifo: boolean }) =>
    sqs.createQueue(instance, name, fifo),
  )
}

export function useDeleteQueue(instance: string) {
  return useSqsMutation(instance, (url: string) => sqs.deleteQueue(instance, url))
}

export function usePurgeQueue(instance: string) {
  return useSqsMutation(instance, (url: string) => sqs.purgeQueue(instance, url))
}

export function useSendMessage(instance: string, url: string) {
  return useSqsMutation(
    instance,
    (message: { body: string; delaySeconds?: number; groupId?: string }) =>
      sqs.sendMessage(instance, url, message),
  )
}

export function useReceiveMessages(instance: string, url: string) {
  return useSqsMutation(instance, (visibilitySeconds: number) =>
    sqs.receiveMessages(instance, url, visibilitySeconds),
  )
}

export function useDeleteMessage(instance: string, url: string) {
  return useSqsMutation(instance, (receiptHandle: string) =>
    sqs.deleteMessage(instance, url, receiptHandle),
  )
}

// --- SSM ---

const ssmKeys = {
  all: (instance: string) => ["ssm", instance] as const,
  parameters: (instance: string) => ["ssm", instance, "parameters"] as const,
  list: (instance: string, prefix: string) => ["ssm", instance, "parameters", prefix] as const,
  parameter: (instance: string, name: string) => ["ssm", instance, "parameter", name] as const,
  history: (instance: string, name: string) =>
    ["ssm", instance, "parameter", name, "history"] as const,
  decrypted: (instance: string, name: string) =>
    ["ssm", instance, "parameter", name, "decrypted"] as const,
}

/** Parameters whose names begin with prefix; the last list stays shown while the next loads. */
export function useParameters(instance: string, prefix: string) {
  return useQuery({
    queryKey: ssmKeys.list(instance, prefix),
    queryFn: () => ssm.listParameters(instance, prefix),
    placeholderData: (previous) => previous,
  })
}

/** A parameter's current version, without decrypting a SecureString. */
export function useParameter(instance: string, name: string) {
  return useQuery({
    queryKey: ssmKeys.parameter(instance, name),
    queryFn: () => ssm.getParameter(instance, name, false),
  })
}

/**
 * A SecureString's plain value, only while enabled (after Reveal). It is
 * dropped from the cache as soon as nothing shows it.
 */
export function useDecryptedValue(instance: string, name: string, enabled: boolean) {
  return useQuery({
    queryKey: ssmKeys.decrypted(instance, name),
    queryFn: async () => (await ssm.getParameter(instance, name, true)).value,
    enabled,
    gcTime: 0,
  })
}

/** Every version of a parameter, newest first. */
export function useParameterHistory(instance: string, name: string) {
  return useQuery({
    queryKey: ssmKeys.history(instance, name),
    queryFn: () => ssm.getHistory(instance, name),
  })
}

export function useCreateParameter(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (parameter: {
      name: string
      type: ParameterType
      value: string
      description?: string
    }) => ssm.createParameter(instance, parameter),
    onSettled: () => qc.invalidateQueries({ queryKey: ssmKeys.all(instance) }),
  })
}

export function usePutParameterValue(instance: string, name: string, type: ParameterType) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (value: string) => ssm.putValue(instance, name, type, value),
    onSettled: () => qc.invalidateQueries({ queryKey: ssmKeys.all(instance) }),
  })
}

/**
 * Deletes a parameter. Only the lists are refetched: the deleted parameter's
 * own views close, and refetching them would only fail.
 */
export function useDeleteParameter(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => ssm.deleteParameter(instance, name),
    onSettled: () => qc.invalidateQueries({ queryKey: ssmKeys.parameters(instance) }),
  })
}

// --- Secrets Manager ------------------------------------------------------

const secretsManagerKeys = {
  all: (instance: string) => ["secretsmanager", instance] as const,
  secrets: (instance: string) => ["secretsmanager", instance, "secrets"] as const,
  secret: (instance: string, name: string) => ["secretsmanager", instance, "secret", name] as const,
  versions: (instance: string, name: string) =>
    ["secretsmanager", instance, "versions", name] as const,
}

export function useSecrets(instance: string) {
  return useQuery({
    queryKey: secretsManagerKeys.secrets(instance),
    queryFn: () => secretsManager.listSecrets(instance),
  })
}

/** A secret's details, never its value. */
export function useSecret(instance: string, name: string) {
  return useQuery({
    queryKey: secretsManagerKeys.secret(instance, name),
    queryFn: () => secretsManager.describeSecret(instance, name),
  })
}

export function useSecretVersions(instance: string, name: string) {
  return useQuery({
    queryKey: secretsManagerKeys.versions(instance, name),
    queryFn: () => secretsManager.listVersions(instance, name),
  })
}

/**
 * Reads a secret's value when a person asks. A mutation, not a query, so
 * nothing fetches it on its own; gcTime 0 drops it once the page unmounts.
 */
export function useRevealSecretValue(instance: string, name: string) {
  return useMutation({
    mutationFn: () => secretsManager.getValue(instance, name),
    gcTime: 0,
  })
}

/** Any change to a secret refreshes every Secrets Manager view of the instance. */
function useSecretsManagerMutation<T, R>(
  instance: string,
  mutationFn: (variables: T) => Promise<R>,
) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: secretsManagerKeys.all(instance) }),
  })
}

export function useCreateSecret(instance: string) {
  return useSecretsManagerMutation(
    instance,
    (secret: { name: string; description?: string; value: string; kmsKeyId?: string }) =>
      secretsManager.createSecret(instance, secret),
  )
}

export function usePutSecretValue(instance: string, name: string) {
  return useSecretsManagerMutation(instance, (value: string) =>
    secretsManager.putValue(instance, name, value),
  )
}

export function useDeleteSecret(instance: string) {
  return useSecretsManagerMutation(
    instance,
    ({ name, deletion }: { name: string; deletion: SecretDeletion }) =>
      secretsManager.deleteSecret(instance, name, deletion),
  )
}

export function useRestoreSecret(instance: string) {
  return useSecretsManagerMutation(instance, (name: string) =>
    secretsManager.restoreSecret(instance, name),
  )
}

// --- SNS ---

const snsKeys = {
  all: (instance: string) => ["sns", instance] as const,
  topics: (instance: string) => ["sns", instance, "topics"] as const,
  topic: (instance: string, name: string) => ["sns", instance, "topic", name] as const,
  subscriptions: (instance: string, arn: string) =>
    ["sns", instance, "subscriptions", arn] as const,
}

export function useTopics(instance: string) {
  return useQuery({ queryKey: snsKeys.topics(instance), queryFn: () => sns.listTopics(instance) })
}

/** A topic's ARN and details, by name. */
export function useTopic(instance: string, name: string) {
  return useQuery({
    queryKey: snsKeys.topic(instance, name),
    queryFn: async () => sns.details(instance, await sns.topicArn(instance, name)),
  })
}

export function useSubscriptions(instance: string, arn: string) {
  return useQuery({
    queryKey: snsKeys.subscriptions(instance, arn),
    queryFn: () => sns.listSubscriptions(instance, arn),
  })
}

/** Any change to a topic refreshes every topic view of the instance. */
function useSnsMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: snsKeys.all(instance) }),
  })
}

export function useCreateTopic(instance: string) {
  return useSnsMutation(
    instance,
    (topic: { name: string; fifo: boolean; contentBasedDeduplication: boolean }) =>
      sns.createTopic(instance, topic),
  )
}

export function useDeleteTopic(instance: string) {
  return useSnsMutation(instance, (arn: string) => sns.deleteTopic(instance, arn))
}

/** Subscribes an endpoint that isn't a queue: an address, a URL or a function's ARN. */
export function useSubscribe(instance: string, arn: string) {
  return useSnsMutation(instance, (subscription: { protocol: string; endpoint: string }) =>
    sns.subscribe(instance, arn, subscription),
  )
}

/**
 * Subscribes a queue, by its URL: looks up its ARN and, if allowSend, first
 * lets the topic send to it through the queue's policy.
 */
export function useSubscribeQueue(instance: string, arn: string) {
  return useSnsMutation(
    instance,
    async (queue: { url: string; allowSend: boolean; rawMessageDelivery: boolean }) => {
      const { arn: queueArn } = await sqs.details(instance, queue.url)
      if (queue.allowSend) {
        await sns.allowTopicToSendToQueue(instance, arn, { url: queue.url, arn: queueArn })
      }
      return sns.subscribe(instance, arn, {
        protocol: "sqs",
        endpoint: queueArn,
        rawMessageDelivery: queue.rawMessageDelivery,
      })
    },
  )
}

export function useUnsubscribe(instance: string) {
  return useSnsMutation(instance, (subscriptionArn: string) =>
    sns.unsubscribe(instance, subscriptionArn),
  )
}

/** Publishing reaches subscribed queues, so it refreshes their views too. */
export function usePublish(instance: string, arn: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (message: {
      body: string
      subject?: string
      attributes?: Record<string, string>
      groupId?: string
      deduplicationId?: string
    }) => sns.publish(instance, arn, message),
    onSettled: () => qc.invalidateQueries({ queryKey: ["sqs", instance] }),
  })
}

// --- KMS ---

const kmsKeys = {
  all: (instance: string) => ["kms", instance] as const,
  keys: (instance: string) => ["kms", instance, "keys"] as const,
  key: (instance: string, key: string) => ["kms", instance, "key", key] as const,
  aliases: (instance: string, key: string) => ["kms", instance, "aliases", key] as const,
}

/** Every key with its details and aliases. */
export function useKmsKeys(instance: string) {
  return useQuery({
    queryKey: kmsKeys.keys(instance),
    queryFn: () => kms.listKeys(instance),
  })
}

export function useKmsKey(instance: string, key: string) {
  return useQuery({
    queryKey: kmsKeys.key(instance, key),
    queryFn: () => kms.describeKey(instance, key),
  })
}

export function useKmsKeyAliases(instance: string, key: string) {
  return useQuery({
    queryKey: kmsKeys.aliases(instance, key),
    queryFn: () => kms.listAliases(instance, key),
  })
}

/** Any change to a key or alias refreshes every KMS view of the instance. */
function useKmsMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: kmsKeys.all(instance) }),
  })
}

/**
 * Creates a key and, when given one, its alias. Returns the key's ID, and
 * the alias's error when only the alias failed, since the key exists anyway.
 */
export function useCreateKmsKey(instance: string) {
  return useKmsMutation(
    instance,
    async (key: { description?: string; spec: KeySpec; usage: KeyUsage; alias?: string }) => {
      const id = await kms.createKey(instance, key)
      if (!key.alias) return { id }
      try {
        await kms.createAlias(instance, id, key.alias)
      } catch (aliasError) {
        return { id, aliasError }
      }
      return { id }
    },
  )
}

export function useCreateKmsAlias(instance: string, key: string) {
  return useKmsMutation(instance, (alias: string) => kms.createAlias(instance, key, alias))
}

export function useDeleteKmsAlias(instance: string) {
  return useKmsMutation(instance, (alias: string) => kms.deleteAlias(instance, alias))
}

export function useEnableKmsKey(instance: string) {
  return useKmsMutation(instance, (key: string) => kms.enableKey(instance, key))
}

export function useDisableKmsKey(instance: string) {
  return useKmsMutation(instance, (key: string) => kms.disableKey(instance, key))
}

export function useScheduleKmsKeyDeletion(instance: string) {
  return useKmsMutation(instance, ({ key, days }: { key: string; days: number }) =>
    kms.scheduleDeletion(instance, key, days),
  )
}

export function useCancelKmsKeyDeletion(instance: string) {
  return useKmsMutation(instance, (key: string) => kms.cancelDeletion(instance, key))
}

// Trying a key changes nothing in it, so these mutations refresh nothing.

export function useKmsEncrypt(instance: string, key: string) {
  return useMutation({
    mutationFn: ({ text, algorithm }: { text: string; algorithm: string }) =>
      kms.encrypt(instance, key, text, algorithm),
  })
}

/** Decrypts on request; gcTime 0 drops the plaintext once the page unmounts. */
export function useKmsDecrypt(instance: string, key: string) {
  return useMutation({
    mutationFn: ({ ciphertext, algorithm }: { ciphertext: string; algorithm: string }) =>
      kms.decrypt(instance, key, ciphertext, algorithm),
    gcTime: 0,
  })
}

export function useKmsSign(instance: string, key: string) {
  return useMutation({
    mutationFn: ({ text, algorithm }: { text: string; algorithm: string }) =>
      kms.sign(instance, key, text, algorithm),
  })
}

export function useKmsVerify(instance: string, key: string) {
  return useMutation({
    mutationFn: (check: { text: string; signature: string; algorithm: string }) =>
      kms.verify(instance, key, check),
  })
}

export function useKmsGenerateMac(instance: string, key: string) {
  return useMutation({
    mutationFn: ({ text, algorithm }: { text: string; algorithm: string }) =>
      kms.generateMac(instance, key, text, algorithm),
  })
}

export function useKmsVerifyMac(instance: string, key: string) {
  return useMutation({
    mutationFn: (check: { text: string; mac: string; algorithm: string }) =>
      kms.verifyMac(instance, key, check),
  })
}

// --- EventBridge ---

const eventBridgeKeys = {
  all: (instance: string) => ["eventbridge", instance] as const,
  buses: (instance: string) => ["eventbridge", instance, "buses"] as const,
  rules: (instance: string, bus: string) => ["eventbridge", instance, "rules", bus] as const,
  targets: (instance: string, bus: string, rule: string) =>
    ["eventbridge", instance, "targets", bus, rule] as const,
}

export function useEventBuses(instance: string) {
  return useQuery({
    queryKey: eventBridgeKeys.buses(instance),
    queryFn: () => eventBridge.listEventBuses(instance),
  })
}

export function useRules(instance: string, bus: string) {
  return useQuery({
    queryKey: eventBridgeKeys.rules(instance, bus),
    queryFn: () => eventBridge.listRules(instance, bus),
  })
}

export function useRuleTargets(instance: string, bus: string, rule: string) {
  return useQuery({
    queryKey: eventBridgeKeys.targets(instance, bus, rule),
    queryFn: () => eventBridge.listTargets(instance, bus, rule),
  })
}

/** Any change to a bus, rule or target refreshes every EventBridge view of the instance. */
function useEventBridgeMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: eventBridgeKeys.all(instance) }),
  })
}

export function useCreateEventBus(instance: string) {
  return useEventBridgeMutation(instance, (bus: { name: string; description: string }) =>
    eventBridge.createEventBus(instance, bus),
  )
}

export function useDeleteEventBus(instance: string) {
  return useEventBridgeMutation(instance, (name: string) =>
    eventBridge.deleteEventBus(instance, name),
  )
}

export function usePutRule(instance: string, bus: string) {
  return useEventBridgeMutation(
    instance,
    (rule: {
      name: string
      description: string
      eventPattern?: string
      scheduleExpression?: string
    }) => eventBridge.putRule(instance, bus, rule),
  )
}

/** Enables or disables a rule. */
export function useSetRuleEnabled(instance: string, bus: string) {
  return useEventBridgeMutation(
    instance,
    ({ name, enabled }: { name: string; enabled: boolean }) =>
      enabled
        ? eventBridge.enableRule(instance, bus, name)
        : eventBridge.disableRule(instance, bus, name),
  )
}

/** Deletes a rule: removes its targets first, since EventBridge refuses otherwise. */
export function useDeleteRule(instance: string, bus: string) {
  return useEventBridgeMutation(instance, async (name: string) => {
    const targets = await eventBridge.listTargets(instance, bus, name)
    if (targets.length > 0) {
      const ids = targets.map((t) => t.id)
      await eventBridge.removeTargets(instance, bus, name, ids)
    }
    await eventBridge.deleteRule(instance, bus, name)
  })
}

/** Adds a target by its ARN: a function, a stream, or anything else EventBridge sends to. */
export function useAddTarget(instance: string, bus: string, rule: string) {
  return useEventBridgeMutation(instance, (arn: string) =>
    eventBridge.putTarget(instance, bus, rule, { id: targetId(arn), arn }),
  )
}

/**
 * Adds a queue target, by the queue's URL: looks up its ARN and, if allowSend,
 * first lets the rule send to it through the queue's policy.
 */
export function useAddQueueTarget(instance: string, bus: string, rule: Rule) {
  return useEventBridgeMutation(instance, async (queue: { url: string; allowSend: boolean }) => {
    const { arn } = await sqs.details(instance, queue.url)
    if (queue.allowSend) {
      await eventBridge.allowRuleToSendToQueue(instance, rule.arn, { url: queue.url, arn })
    }
    await eventBridge.putTarget(instance, bus, rule.name, { id: targetId(arn), arn })
  })
}

/** Adds a topic target and, if allowPublish, first lets the rule publish to it. */
export function useAddTopicTarget(instance: string, bus: string, rule: Rule) {
  return useEventBridgeMutation(instance, async (topic: { arn: string; allowPublish: boolean }) => {
    if (topic.allowPublish) {
      await eventBridge.allowRuleToPublishToTopic(instance, rule.arn, topic.arn)
    }
    await eventBridge.putTarget(instance, bus, rule.name, {
      id: targetId(topic.arn),
      arn: topic.arn,
    })
  })
}

export function useRemoveTarget(instance: string, bus: string, rule: string) {
  return useEventBridgeMutation(instance, (id: string) =>
    eventBridge.removeTargets(instance, bus, rule, [id]),
  )
}

/** Putting an event reaches queues through rules, so it refreshes their views too. */
export function usePutEvent(instance: string, bus: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (event: { source: string; detailType: string; detail: string }) =>
      eventBridge.putEvent(instance, bus, event),
    onSettled: () => qc.invalidateQueries({ queryKey: ["sqs", instance] }),
  })
}

// --- CloudWatch Logs ---

const logsKeys = {
  all: (instance: string) => ["cloudwatchlogs", instance] as const,
  groups: (instance: string) => ["cloudwatchlogs", instance, "groups"] as const,
  list: (instance: string, prefix: string) =>
    ["cloudwatchlogs", instance, "groups", prefix] as const,
  group: (instance: string, name: string) => ["cloudwatchlogs", instance, "group", name] as const,
  streams: (instance: string, group: string) =>
    ["cloudwatchlogs", instance, "group", group, "streams"] as const,
  search: (instance: string, group: string, search: { pattern: string; startTime?: number }) =>
    ["cloudwatchlogs", instance, "group", group, "search", search] as const,
}

/** Log groups whose names begin with prefix; the last list stays shown while the next loads. */
export function useLogGroups(instance: string, prefix: string) {
  return useQuery({
    queryKey: logsKeys.list(instance, prefix),
    queryFn: () => logs.listLogGroups(instance, prefix),
    placeholderData: (previous) => previous,
  })
}

export function useLogGroup(instance: string, name: string) {
  return useQuery({
    queryKey: logsKeys.group(instance, name),
    queryFn: () => logs.getLogGroup(instance, name),
  })
}

/** A group's streams, newest event first; polled, since streams come and go. */
export function useLogStreams(instance: string, group: string) {
  return useQuery({
    queryKey: logsKeys.streams(instance, group),
    queryFn: () => logs.listLogStreams(instance, group),
    refetchInterval: 10_000,
  })
}

/**
 * The events across a group's streams that match a search, a page at a time.
 * Nothing is searched until search is set.
 */
export function useLogSearch(
  instance: string,
  group: string,
  search: { pattern: string; startTime?: number } | undefined,
) {
  return useInfiniteQuery({
    queryKey: logsKeys.search(instance, group, search ?? { pattern: "" }),
    queryFn: ({ pageParam }) =>
      logs.filterLogEvents(instance, group, search ?? { pattern: "" }, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextToken,
    enabled: search !== undefined,
  })
}

/** Any change in CloudWatch Logs refreshes every view of it for the instance. */
function useLogsMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: logsKeys.all(instance) }),
  })
}

export function useCreateLogGroup(instance: string) {
  return useLogsMutation(instance, ({ name, retention }: { name: string; retention?: number }) =>
    logs.createLogGroup(instance, name, retention),
  )
}

/**
 * Deletes a log group. Only the lists are refetched: the deleted group's own
 * views close, and refetching them would only fail.
 */
export function useDeleteLogGroup(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => logs.deleteLogGroup(instance, name),
    onSettled: () => qc.invalidateQueries({ queryKey: logsKeys.groups(instance) }),
  })
}

/** Sets a group's retention in days; undefined keeps its events forever. */
export function useSetRetention(instance: string, group: string) {
  return useLogsMutation(instance, (days: number | undefined) =>
    logs.setRetention(instance, group, days),
  )
}

export function useDeleteLogStream(instance: string, group: string) {
  return useLogsMutation(instance, (stream: string) =>
    logs.deleteLogStream(instance, group, stream),
  )
}

export function useWriteLogEvent(instance: string, group: string) {
  return useLogsMutation(
    instance,
    (event: { stream: string; newStream: boolean; message: string }) =>
      logs.writeLogEvent(instance, group, event),
  )
}
