import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import {
  type AcmCertificateDetails,
  type AcmImport,
  type AcmNewCertificate,
  type AcmTag,
  type AlarmState,
  type ApiRouteInput,
  type AssumeRoleRequest,
  acm,
  apiGateway,
  type CfFunctionDetails,
  type CfFunctionNew,
  type CfFunctionStage,
  type CloudTrailLookup,
  type CloudTrailPageParam,
  cfFunctions,
  cloudFormation,
  cloudFront,
  cloudTrail,
  cloudWatch,
  cognito,
  type DbDeletion,
  type DbModification,
  type DbNewInstance,
  type DistributionDeleteStep,
  type DistributionFunctionAssociation,
  dbIsSettling,
  dbSnapshotIsSettling,
  type EcrNewRepository,
  ecr,
  engine,
  eventBridge,
  type IamPrincipal,
  iam,
  type KeySpec,
  type KeyUsage,
  type KvsKey,
  type KvsStore,
  keyValueStores,
  kms,
  type LambdaCode,
  type LambdaConfigurationChange,
  type LambdaNewFunction,
  type LambdaSqsMappingRequest,
  lambda,
  lambdaIsSettling,
  logs,
  type MetricDataQuery,
  type NewAlarm,
  type NewApiGatewayApi,
  type NewApiIntegration,
  type NewAppClient,
  type NewDatapoint,
  type NewDistribution,
  type NewPasswordRequest,
  type NewPoolUser,
  type NewTrail,
  type NewUserPool,
  type ParameterType,
  type RdsEngine,
  type RecordInput,
  type RecordType,
  type ResourceRecord,
  type Rule,
  rds,
  route53,
  type SecretDeletion,
  type SesEmail,
  type SesIdentityDetails,
  type SesSuppressionReason,
  type SignInRequest,
  type StackChangeSetNew,
  type StackDriftDetection,
  type StackNew,
  s3,
  secretsManager,
  services,
  ses,
  sns,
  sqs,
  ssm,
  sts,
  type Trail,
  targetId,
  type VpcDeleteStep,
  type VpcNewRule,
  vpc,
  type WafIpSet,
  type WafNewIpSet,
  type WafNewWebAcl,
  type WafScope,
  type WafWebAclRef,
  waf,
  xray,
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

// --- Route 53 ---

const route53Keys = {
  all: (instance: string) => ["route53", instance] as const,
  zones: (instance: string) => ["route53", instance, "zones"] as const,
  zone: (instance: string, zone: string) => ["route53", instance, "zone", zone] as const,
  records: (instance: string, zone: string) =>
    ["route53", instance, "zone", zone, "records"] as const,
}

/** Every hosted zone on an instance. */
export function useHostedZones(instance: string) {
  return useQuery({
    queryKey: route53Keys.zones(instance),
    queryFn: () => route53.listHostedZones(instance),
  })
}

/** One hosted zone, by its bare ID. */
export function useHostedZone(instance: string, zone: string) {
  return useQuery({
    queryKey: route53Keys.zone(instance, zone),
    queryFn: () => route53.getHostedZone(instance, zone),
  })
}

/** Every record in a hosted zone. */
export function useResourceRecords(instance: string, zone: string) {
  return useQuery({
    queryKey: route53Keys.records(instance, zone),
    queryFn: () => route53.listRecords(instance, zone),
  })
}

/** Creates a public hosted zone; resolves to its bare ID. */
export function useCreateHostedZone(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (zone: { name: string; comment?: string }) =>
      route53.createHostedZone(instance, zone),
    onSettled: () => qc.invalidateQueries({ queryKey: route53Keys.zones(instance) }),
  })
}

/**
 * Deletes a hosted zone, and with deleteRecords its records first. Only the
 * list is refetched: the deleted zone's own views would only fail.
 */
export function useDeleteHostedZone(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ zone, deleteRecords }: { zone: string; deleteRecords: boolean }) =>
      route53.deleteHostedZone(instance, zone, deleteRecords),
    onSettled: () => qc.invalidateQueries({ queryKey: route53Keys.zones(instance) }),
  })
}

/** Creates or replaces a record; the zone's record count changes too, so all of Route 53 refetches. */
export function useUpsertRecord(instance: string, zone: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (record: RecordInput) => route53.upsertRecord(instance, zone, record),
    onSettled: () => qc.invalidateQueries({ queryKey: route53Keys.all(instance) }),
  })
}

/** Deletes one record exactly as listed. */
export function useDeleteRecord(instance: string, zone: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (record: ResourceRecord) => route53.deleteRecord(instance, zone, record),
    onSettled: () => qc.invalidateQueries({ queryKey: route53Keys.all(instance) }),
  })
}

/** Asks Route 53's DNS for a name and type in a zone; changes nothing. */
export function useTestDnsAnswer(instance: string, zone: string) {
  return useMutation({
    mutationFn: (query: { name: string; type: RecordType }) =>
      route53.testDnsAnswer(instance, zone, query),
  })
}

// --- CloudWatch ---

const cloudWatchKeys = {
  all: (instance: string) => ["cloudwatch", instance] as const,
  alarms: (instance: string) => ["cloudwatch", instance, "alarms"] as const,
  alarm: (instance: string, name: string) => ["cloudwatch", instance, "alarm", name] as const,
  history: (instance: string, name: string) =>
    ["cloudwatch", instance, "alarm", name, "history"] as const,
  metrics: (instance: string, namespace: string) =>
    ["cloudwatch", instance, "metrics", namespace] as const,
  data: (instance: string, query: Omit<MetricDataQuery, "start" | "end">, rangeMs: number) =>
    ["cloudwatch", instance, "data", query, rangeMs] as const,
}

/** Every alarm, polled every few seconds while the window is visible, since states change. */
export function useAlarms(instance: string) {
  return useQuery({
    queryKey: cloudWatchKeys.alarms(instance),
    queryFn: () => cloudWatch.listAlarms(instance),
    refetchInterval: 5_000,
  })
}

/** One alarm, by name, polled like the list. */
export function useAlarm(instance: string, name: string) {
  return useQuery({
    queryKey: cloudWatchKeys.alarm(instance, name),
    queryFn: () => cloudWatch.getAlarm(instance, name),
    refetchInterval: 5_000,
  })
}

/** An alarm's history, newest first, polled like the alarm. */
export function useAlarmHistory(instance: string, name: string) {
  return useQuery({
    queryKey: cloudWatchKeys.history(instance, name),
    queryFn: () => cloudWatch.alarmHistory(instance, name),
    refetchInterval: 5_000,
  })
}

/** The metrics in a namespace ("" for all); the last list stays shown while the next loads. */
export function useMetrics(instance: string, namespace: string) {
  return useQuery({
    queryKey: cloudWatchKeys.metrics(instance, namespace),
    queryFn: () => cloudWatch.listMetrics(instance, namespace),
    placeholderData: (previous) => previous,
    refetchInterval: 10_000,
  })
}

/**
 * A metric's datapoints over the last rangeMs milliseconds. The range ends at
 * each fetch, so the polled chart moves with the clock; the result holds the
 * range it covers (milliseconds). Nothing is read while query is undefined.
 */
export function useMetricData(
  instance: string,
  query: Omit<MetricDataQuery, "start" | "end"> | undefined,
  rangeMs: number,
) {
  return useQuery({
    queryKey: query
      ? cloudWatchKeys.data(instance, query, rangeMs)
      : ["cloudwatch", instance, "data", "none"],
    queryFn: async () => {
      const end = Date.now()
      const start = end - rangeMs
      if (!query) {
        return { start, end, points: [] } // never runs: the query is disabled without one
      }
      const points = await cloudWatch.getMetricData(instance, { ...query, start, end })
      return { start, end, points }
    },
    enabled: query !== undefined,
    placeholderData: (previous) => previous,
    refetchInterval: 15_000,
  })
}

/** Any change in CloudWatch refreshes every view of it for the instance. */
function useCloudWatchMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: cloudWatchKeys.all(instance) }),
  })
}

export function useCreateAlarm(instance: string) {
  return useCloudWatchMutation(instance, (alarm: NewAlarm) =>
    cloudWatch.putMetricAlarm(instance, alarm),
  )
}

/**
 * Deletes an alarm. Only the list is refetched: the deleted alarm's own views
 * close, and refetching them would only fail.
 */
export function useDeleteAlarm(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => cloudWatch.deleteAlarm(instance, name),
    onSettled: () => qc.invalidateQueries({ queryKey: cloudWatchKeys.alarms(instance) }),
  })
}

/**
 * Sets an alarm's state. Its actions can notify SNS topics and so reach
 * subscribed queues, so their views are refreshed too.
 */
export function useSetAlarmState(instance: string, name: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ state, reason }: { state: AlarmState; reason: string }) =>
      cloudWatch.setAlarmState(instance, name, state, reason),
    onSettled: async () => {
      await qc.invalidateQueries({ queryKey: cloudWatchKeys.all(instance) })
      await qc.invalidateQueries({ queryKey: ["sqs", instance] })
    },
  })
}

export function useSetAlarmActionsEnabled(instance: string, name: string) {
  return useCloudWatchMutation(instance, (enabled: boolean) =>
    cloudWatch.setActionsEnabled(instance, name, enabled),
  )
}

export function usePutMetricData(instance: string) {
  return useCloudWatchMutation(instance, (datapoint: NewDatapoint) =>
    cloudWatch.putMetricData(instance, datapoint),
  )
}

// --- X-Ray ---

const xrayKeys = {
  all: (instance: string) => ["xray", instance] as const,
  traces: (instance: string, rangeMs: number, filter: string) =>
    ["xray", instance, "traces", rangeMs, filter] as const,
  trace: (instance: string, id: string) => ["xray", instance, "trace", id] as const,
  graph: (instance: string, id: string) => ["xray", instance, "graph", id] as const,
  destination: (instance: string) => ["xray", instance, "destination"] as const,
}

/**
 * The traces of the last rangeMs milliseconds that match filter; polled, since
 * traces keep arriving. The last list stays shown while the next loads.
 */
export function useTraceSummaries(instance: string, rangeMs: number, filter: string) {
  return useQuery({
    queryKey: xrayKeys.traces(instance, rangeMs, filter),
    queryFn: () => xray.listTraceSummaries(instance, rangeMs, filter),
    placeholderData: (previous) => previous,
    refetchInterval: 5_000,
  })
}

export function useTrace(instance: string, id: string) {
  return useQuery({
    queryKey: xrayKeys.trace(instance, id),
    queryFn: () => xray.getTrace(instance, id),
  })
}

export function useTraceGraph(instance: string, id: string) {
  return useQuery({
    queryKey: xrayKeys.graph(instance, id),
    queryFn: () => xray.getTraceGraph(instance, id),
  })
}

export function useTraceDestination(instance: string) {
  return useQuery({
    queryKey: xrayKeys.destination(instance),
    queryFn: () => xray.getDestination(instance),
  })
}

/** Sends segment documents; every X-Ray view of the instance refreshes after. */
export function usePutTraceSegments(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (documents: string[]) => xray.putTraceSegments(instance, documents),
    onSettled: () => qc.invalidateQueries({ queryKey: xrayKeys.all(instance) }),
  })
}

// --- STS ---

const stsKeys = {
  callerIdentity: (instance: string) => ["sts", instance, "caller-identity"] as const,
  roles: (instance: string) => ["sts", instance, "roles"] as const,
}

/** Who the instance's calls are signed as. */
export function useCallerIdentity(instance: string) {
  return useQuery({
    queryKey: stsKeys.callerIdentity(instance),
    queryFn: () => sts.getCallerIdentity(instance),
  })
}

/** The IAM roles a person can pick to assume. */
export function useAssumableRoles(instance: string) {
  return useQuery({
    queryKey: stsKeys.roles(instance),
    queryFn: () => sts.listRoles(instance),
  })
}

/**
 * Assumes a role when a person asks. A mutation with gcTime 0, so the
 * credentials never reach the query cache; the page copies them into local
 * state and resets the mutation.
 */
export function useAssumeRole(instance: string) {
  return useMutation({
    mutationFn: (request: AssumeRoleRequest) => sts.assumeRole(instance, request),
    gcTime: 0,
  })
}

/** Gets a session token when a person asks; kept out of the cache like useAssumeRole. */
export function useGetSessionToken(instance: string) {
  return useMutation({
    mutationFn: (durationSeconds: number) => sts.getSessionToken(instance, durationSeconds),
    gcTime: 0,
  })
}

/** Looks up the account an access key ID belongs to. */
export function useGetAccessKeyInfo(instance: string) {
  return useMutation({
    mutationFn: (accessKeyId: string) => sts.getAccessKeyInfo(instance, accessKeyId),
  })
}

/** Decodes an encoded authorization failure message. */
export function useDecodeAuthorizationMessage(instance: string) {
  return useMutation({
    mutationFn: (message: string) => sts.decodeAuthorizationMessage(instance, message),
    gcTime: 0,
  })
}

// --- IAM ---

const iamKeys = {
  all: (instance: string) => ["iam", instance] as const,
  account: (instance: string) => ["iam", instance, "account"] as const,
  users: (instance: string) => ["iam", instance, "users"] as const,
  user: (instance: string, user: string) => ["iam", instance, "user", user] as const,
  accessKeys: (instance: string, user: string) => ["iam", instance, "accessKeys", user] as const,
  groups: (instance: string, user: string) => ["iam", instance, "groups", user] as const,
  roles: (instance: string) => ["iam", instance, "roles"] as const,
  role: (instance: string, role: string) => ["iam", instance, "role", role] as const,
  policies: (instance: string, includeAwsManaged: boolean) =>
    ["iam", instance, "policies", includeAwsManaged] as const,
  policy: (instance: string, name: string) => ["iam", instance, "policy", name] as const,
  versions: (instance: string, arn: string) => ["iam", instance, "versions", arn] as const,
  document: (instance: string, arn: string, version: string) =>
    ["iam", instance, "document", arn, version] as const,
  entities: (instance: string, arn: string) => ["iam", instance, "entities", arn] as const,
  attached: (instance: string, principal: IamPrincipal) =>
    ["iam", instance, "attached", principal.type, principal.name] as const,
  inline: (instance: string, principal: IamPrincipal) =>
    ["iam", instance, "inline", principal.type, principal.name] as const,
  inlineDocument: (instance: string, principal: IamPrincipal, policy: string) =>
    ["iam", instance, "inlineDocument", principal.type, principal.name, policy] as const,
}

/** The account the instance runs as; it doesn't change while it runs. */
export function useIamAccountId(instance: string) {
  return useQuery({
    queryKey: iamKeys.account(instance),
    queryFn: () => iam.accountId(instance),
    staleTime: Number.POSITIVE_INFINITY,
  })
}

export function useIamUsers(instance: string) {
  return useQuery({ queryKey: iamKeys.users(instance), queryFn: () => iam.listUsers(instance) })
}

export function useIamUser(instance: string, user: string) {
  return useQuery({
    queryKey: iamKeys.user(instance, user),
    queryFn: () => iam.getUser(instance, user),
  })
}

export function useAccessKeys(instance: string, user: string) {
  return useQuery({
    queryKey: iamKeys.accessKeys(instance, user),
    queryFn: () => iam.listAccessKeys(instance, user),
  })
}

export function useGroupsForUser(instance: string, user: string) {
  return useQuery({
    queryKey: iamKeys.groups(instance, user),
    queryFn: () => iam.listGroupsForUser(instance, user),
  })
}

/** Every IAM role in the instance, by name. */
export function useRoles(instance: string) {
  return useQuery({ queryKey: iamKeys.roles(instance), queryFn: () => iam.listRoles(instance) })
}

export function useIamRole(instance: string, role: string) {
  return useQuery({
    queryKey: iamKeys.role(instance, role),
    queryFn: () => iam.getRole(instance, role),
  })
}

/** Managed policies: this account's, plus AWS's when asked. */
export function useIamPolicies(instance: string, includeAwsManaged: boolean) {
  return useQuery({
    queryKey: iamKeys.policies(instance, includeAwsManaged),
    queryFn: () => iam.listPolicies(instance, includeAwsManaged),
  })
}

/** A managed policy by name. */
export function useIamPolicy(instance: string, name: string) {
  return useQuery({
    queryKey: iamKeys.policy(instance, name),
    queryFn: () => iam.findPolicy(instance, name),
  })
}

export function usePolicyVersions(instance: string, arn: string) {
  return useQuery({
    queryKey: iamKeys.versions(instance, arn),
    queryFn: () => iam.listPolicyVersions(instance, arn),
  })
}

export function usePolicyDocument(instance: string, arn: string, version: string) {
  return useQuery({
    queryKey: iamKeys.document(instance, arn, version),
    queryFn: () => iam.getPolicyDocument(instance, arn, version),
  })
}

export function usePolicyEntities(instance: string, arn: string) {
  return useQuery({
    queryKey: iamKeys.entities(instance, arn),
    queryFn: () => iam.listEntitiesForPolicy(instance, arn),
  })
}

export function useAttachedPolicies(instance: string, principal: IamPrincipal) {
  return useQuery({
    queryKey: iamKeys.attached(instance, principal),
    queryFn: () => iam.listAttachedPolicies(instance, principal),
  })
}

export function useInlinePolicies(instance: string, principal: IamPrincipal) {
  return useQuery({
    queryKey: iamKeys.inline(instance, principal),
    queryFn: () => iam.listInlinePolicies(instance, principal),
  })
}

export function useInlinePolicyDocument(instance: string, principal: IamPrincipal, policy: string) {
  return useQuery({
    queryKey: iamKeys.inlineDocument(instance, principal, policy),
    queryFn: () => iam.getInlinePolicy(instance, principal, policy),
  })
}

/** Any change in IAM refreshes every IAM view of the instance. */
function useIamMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: iamKeys.all(instance) }),
  })
}

export function useCreateIamUser(instance: string) {
  return useIamMutation(instance, (user: { name: string; path?: string }) =>
    iam.createUser(instance, user),
  )
}

export function useDeleteIamUser(instance: string) {
  return useIamMutation(
    instance,
    ({ user, removeAccess }: { user: string; removeAccess: boolean }) =>
      iam.deleteUser(instance, user, removeAccess),
  )
}

/** Creates an access key; gcTime 0 drops its secret once the dialog lets go of it. */
export function useCreateAccessKey(instance: string, user: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => iam.createAccessKey(instance, user),
    gcTime: 0,
    onSettled: () => qc.invalidateQueries({ queryKey: iamKeys.accessKeys(instance, user) }),
  })
}

export function useUpdateAccessKey(instance: string, user: string) {
  return useIamMutation(instance, ({ key, status }: { key: string; status: string }) =>
    iam.updateAccessKey(instance, user, key, status),
  )
}

export function useDeleteAccessKey(instance: string, user: string) {
  return useIamMutation(instance, (key: string) => iam.deleteAccessKey(instance, user, key))
}

export function useCreateRole(instance: string) {
  return useIamMutation(
    instance,
    (role: { name: string; description?: string; trustPolicy: string }) =>
      iam.createRole(instance, role),
  )
}

export function useUpdateTrustPolicy(instance: string, role: string) {
  return useIamMutation(instance, (trustPolicy: string) =>
    iam.updateTrustPolicy(instance, role, trustPolicy),
  )
}

export function useDeleteRole(instance: string) {
  return useIamMutation(
    instance,
    ({ role, removeAccess }: { role: string; removeAccess: boolean }) =>
      iam.deleteRole(instance, role, removeAccess),
  )
}

export function useCreateIamPolicy(instance: string) {
  return useIamMutation(
    instance,
    (policy: { name: string; description?: string; document: string }) =>
      iam.createPolicy(instance, policy),
  )
}

export function useDeleteIamPolicy(instance: string) {
  return useIamMutation(instance, ({ arn, removeAll }: { arn: string; removeAll: boolean }) =>
    iam.deletePolicy(instance, arn, removeAll),
  )
}

export function useCreatePolicyVersion(instance: string, arn: string) {
  return useIamMutation(
    instance,
    ({ document, setAsDefault }: { document: string; setAsDefault: boolean }) =>
      iam.createPolicyVersion(instance, arn, document, setAsDefault),
  )
}

export function useSetDefaultPolicyVersion(instance: string, arn: string) {
  return useIamMutation(instance, (version: string) =>
    iam.setDefaultPolicyVersion(instance, arn, version),
  )
}

export function useDeletePolicyVersion(instance: string, arn: string) {
  return useIamMutation(instance, (version: string) =>
    iam.deletePolicyVersion(instance, arn, version),
  )
}

export function useAttachPolicy(instance: string, principal: IamPrincipal) {
  return useIamMutation(instance, (arn: string) => iam.attachPolicy(instance, principal, arn))
}

export function useDetachPolicy(instance: string, principal: IamPrincipal) {
  return useIamMutation(instance, (arn: string) => iam.detachPolicy(instance, principal, arn))
}

export function usePutInlinePolicy(instance: string, principal: IamPrincipal) {
  return useIamMutation(instance, ({ policy, document }: { policy: string; document: string }) =>
    iam.putInlinePolicy(instance, principal, policy, document),
  )
}

export function useDeleteInlinePolicy(instance: string, principal: IamPrincipal) {
  return useIamMutation(instance, (policy: string) =>
    iam.deleteInlinePolicy(instance, principal, policy),
  )
}

/** Runs the policy simulator; it changes nothing, so nothing refreshes. */
export function useSimulatePolicy(instance: string, principalArn: string) {
  return useMutation({
    mutationFn: ({ actions, resource }: { actions: string[]; resource: string }) =>
      iam.simulate(instance, principalArn, actions, resource),
  })
}

// --- Cognito ---

const cognitoKeys = {
  all: (instance: string) => ["cognito", instance] as const,
  pools: (instance: string) => ["cognito", instance, "pools"] as const,
  pool: (instance: string, pool: string) => ["cognito", instance, "pool", pool] as const,
  users: (instance: string, pool: string) => ["cognito", instance, "users", pool] as const,
  groups: (instance: string, pool: string) => ["cognito", instance, "groups", pool] as const,
  members: (instance: string, pool: string, group: string) =>
    ["cognito", instance, "members", pool, group] as const,
  clients: (instance: string, pool: string) => ["cognito", instance, "clients", pool] as const,
}

/** Every user pool of the instance. */
export function useUserPools(instance: string) {
  return useQuery({
    queryKey: cognitoKeys.pools(instance),
    queryFn: () => cognito.listUserPools(instance),
  })
}

/** A user pool's details. */
export function useUserPool(instance: string, pool: string) {
  return useQuery({
    queryKey: cognitoKeys.pool(instance, pool),
    queryFn: () => cognito.describeUserPool(instance, pool),
  })
}

/** Every user in a pool. */
export function usePoolUsers(instance: string, pool: string) {
  return useQuery({
    queryKey: cognitoKeys.users(instance, pool),
    queryFn: () => cognito.listUsers(instance, pool),
  })
}

/** Every group in a pool. */
export function usePoolGroups(instance: string, pool: string) {
  return useQuery({
    queryKey: cognitoKeys.groups(instance, pool),
    queryFn: () => cognito.listGroups(instance, pool),
  })
}

/** The users in one group. */
export function useGroupMembers(instance: string, pool: string, group: string) {
  return useQuery({
    queryKey: cognitoKeys.members(instance, pool, group),
    queryFn: () => cognito.listUsersInGroup(instance, pool, group),
  })
}

/** A pool's app clients, without their secrets. */
export function useAppClients(instance: string, pool: string) {
  return useQuery({
    queryKey: cognitoKeys.clients(instance, pool),
    queryFn: () => cognito.listAppClients(instance, pool),
  })
}

/** Any change in Cognito refreshes every Cognito view of the instance. */
function useCognitoMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: cognitoKeys.all(instance) }),
  })
}

/** Creates a user pool; resolves to its ID. */
export function useCreateUserPool(instance: string) {
  return useCognitoMutation(instance, (pool: NewUserPool) => cognito.createUserPool(instance, pool))
}

export function useDeleteUserPool(instance: string) {
  return useCognitoMutation(instance, (pool: string) => cognito.deleteUserPool(instance, pool))
}

export function useCreatePoolUser(instance: string, pool: string) {
  return useCognitoMutation(instance, (user: NewPoolUser) =>
    cognito.createUser(instance, pool, user),
  )
}

export function useSetUserPassword(instance: string, pool: string) {
  return useCognitoMutation(
    instance,
    (change: { username: string; password: string; permanent: boolean }) =>
      cognito.setUserPassword(instance, pool, change.username, change.password, change.permanent),
  )
}

export function useSetUserEnabled(instance: string, pool: string) {
  return useCognitoMutation(instance, (change: { username: string; enabled: boolean }) =>
    cognito.setUserEnabled(instance, pool, change.username, change.enabled),
  )
}

export function useDeletePoolUser(instance: string, pool: string) {
  return useCognitoMutation(instance, (username: string) =>
    cognito.deleteUser(instance, pool, username),
  )
}

export function useCreatePoolGroup(instance: string, pool: string) {
  return useCognitoMutation(instance, (group: { name: string; description?: string }) =>
    cognito.createGroup(instance, pool, group),
  )
}

export function useDeletePoolGroup(instance: string, pool: string) {
  return useCognitoMutation(instance, (group: string) => cognito.deleteGroup(instance, pool, group))
}

export function useAddUserToGroup(instance: string, pool: string, group: string) {
  return useCognitoMutation(instance, (username: string) =>
    cognito.addUserToGroup(instance, pool, group, username),
  )
}

export function useRemoveUserFromGroup(instance: string, pool: string, group: string) {
  return useCognitoMutation(instance, (username: string) =>
    cognito.removeUserFromGroup(instance, pool, group, username),
  )
}

/** Creates an app client; resolves to its ID. */
export function useCreateAppClient(instance: string, pool: string) {
  return useCognitoMutation(instance, (client: NewAppClient) =>
    cognito.createAppClient(instance, pool, client),
  )
}

export function useDeleteAppClient(instance: string, pool: string) {
  return useCognitoMutation(instance, (clientId: string) =>
    cognito.deleteAppClient(instance, pool, clientId),
  )
}

/**
 * Signs in. A mutation, so nothing runs on its own; gcTime 0 drops the
 * outcome (tokens included) as soon as no one observes it.
 */
export function useCognitoSignIn(instance: string) {
  return useMutation({
    mutationFn: (request: SignInRequest) => cognito.signIn(instance, request),
    gcTime: 0,
  })
}

/** Answers a NEW_PASSWORD_REQUIRED challenge; like signing in, its outcome isn't kept. */
export function useCognitoNewPassword(instance: string) {
  return useMutation({
    mutationFn: (request: NewPasswordRequest) => cognito.setNewPassword(instance, request),
    gcTime: 0,
  })
}

// --- SES ---

const sesKeys = {
  identities: (instance: string) => ["ses", instance, "identities"] as const,
  identity: (instance: string, identity: string) =>
    ["ses", instance, "identities", identity] as const,
  account: (instance: string) => ["ses", instance, "account"] as const,
  suppressed: (instance: string) => ["ses", instance, "suppressed"] as const,
}

/** Every email identity on an instance; polls while one is still being verified. */
export function useSesIdentities(instance: string) {
  return useQuery({
    queryKey: sesKeys.identities(instance),
    queryFn: () => ses.listIdentities(instance),
    refetchInterval: (q) =>
      q.state.data?.some((i) => i.verificationStatus === "PENDING") ? 3_000 : false,
  })
}

/** One email identity; polls while its verification is pending. */
export function useSesIdentity(instance: string, identity: string) {
  return useQuery({
    queryKey: sesKeys.identity(instance, identity),
    queryFn: () => ses.getIdentity(instance, identity),
    refetchInterval: (q) => (q.state.data?.verificationStatus === "PENDING" ? 3_000 : false),
  })
}

/** Starts verifying an email address or a domain. */
export function useCreateSesIdentity(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (identity: string) => ses.createIdentity(instance, identity),
    onSettled: () => qc.invalidateQueries({ queryKey: sesKeys.identities(instance) }),
  })
}

/** Deletes an email identity. Only the list is refetched: its own page would only fail. */
export function useDeleteSesIdentity(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (identity: string) => ses.deleteIdentity(instance, identity),
    onSettled: () => qc.invalidateQueries({ queryKey: sesKeys.identities(instance), exact: true }),
  })
}

/** Adds a domain's DKIM records to its Route 53 hosted zone; resolves to the zone's name. */
export function usePublishDkimRecords(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (identity: SesIdentityDetails) => ses.publishDkimRecords(instance, identity),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["route53", instance] })
      qc.invalidateQueries({ queryKey: sesKeys.identities(instance) })
    },
  })
}

/** Sends a Simple email; resolves to its message ID. The send count changes, so the account refetches. */
export function useSendSesEmail(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (email: SesEmail) => ses.sendEmail(instance, email),
    onSettled: () => qc.invalidateQueries({ queryKey: sesKeys.account(instance) }),
  })
}

/** The account's sending limits and switches; polls while a production access review is pending. */
export function useSesAccount(instance: string) {
  return useQuery({
    queryKey: sesKeys.account(instance),
    queryFn: () => ses.getAccount(instance),
    refetchInterval: (q) => (q.state.data?.productionAccessReview === "PENDING" ? 1_000 : false),
  })
}

/** Asks to leave the sandbox. */
export function useRequestSesProductionAccess(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => ses.requestProductionAccess(instance),
    onSettled: () => qc.invalidateQueries({ queryKey: sesKeys.account(instance) }),
  })
}

/** Every address on the account's suppression list. */
export function useSesSuppressedDestinations(instance: string) {
  return useQuery({
    queryKey: sesKeys.suppressed(instance),
    queryFn: () => ses.listSuppressedDestinations(instance),
  })
}

/** Adds an address to the suppression list. */
export function usePutSesSuppressedDestination(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ email, reason }: { email: string; reason: SesSuppressionReason }) =>
      ses.putSuppressedDestination(instance, email, reason),
    onSettled: () => qc.invalidateQueries({ queryKey: sesKeys.suppressed(instance) }),
  })
}

/** Removes an address from the suppression list. */
export function useDeleteSesSuppressedDestination(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (email: string) => ses.deleteSuppressedDestination(instance, email),
    onSettled: () => qc.invalidateQueries({ queryKey: sesKeys.suppressed(instance) }),
  })
}

// --- CloudTrail ---

const cloudTrailKeys = {
  all: (instance: string) => ["cloudtrail", instance] as const,
  events: (instance: string, lookup: CloudTrailLookup) =>
    ["cloudtrail", instance, "events", lookup] as const,
  trails: (instance: string) => ["cloudtrail", instance, "trails"] as const,
  status: (instance: string, name: string) => ["cloudtrail", instance, "status", name] as const,
  logFile: (instance: string, name: string) => ["cloudtrail", instance, "log-file", name] as const,
}

/**
 * The event history that matches lookup, a page at a time; polled, since
 * events keep arriving. The last list stays shown while the next loads.
 */
export function useCloudTrailEvents(instance: string, lookup: CloudTrailLookup) {
  return useInfiniteQuery({
    queryKey: cloudTrailKeys.events(instance, lookup),
    queryFn: ({ pageParam }) => cloudTrail.lookupEvents(instance, lookup, pageParam),
    initialPageParam: {} as CloudTrailPageParam,
    getNextPageParam: (last) => last.next,
    placeholderData: (previous) => previous,
    refetchInterval: 5_000,
  })
}

export function useTrails(instance: string) {
  return useQuery({
    queryKey: cloudTrailKeys.trails(instance),
    queryFn: () => cloudTrail.listTrails(instance),
  })
}

/** A trail's logging and latest delivery; polled, since deliveries keep happening. */
export function useTrailStatus(instance: string, name: string) {
  return useQuery({
    queryKey: cloudTrailKeys.status(instance, name),
    queryFn: () => cloudTrail.trailStatus(instance, name),
    refetchInterval: 5_000,
  })
}

/** The key of the newest log file a trail wrote to its bucket; polled like its status. */
export function useTrailLatestLogFile(instance: string, trail: Trail) {
  return useQuery({
    queryKey: cloudTrailKeys.logFile(instance, trail.name),
    queryFn: () => cloudTrail.latestLogFile(instance, trail),
    refetchInterval: 5_000,
  })
}

/** Any change in CloudTrail refreshes every view of it for the instance. */
function useCloudTrailMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: cloudTrailKeys.all(instance) }),
  })
}

/** Creates a trail; with allowDelivery it also changes the bucket's policy. */
export function useCreateTrail(instance: string) {
  return useCloudTrailMutation(instance, (trail: NewTrail) =>
    cloudTrail.createTrail(instance, trail),
  )
}

export function useSetTrailLogging(instance: string) {
  return useCloudTrailMutation(instance, ({ name, logging }: { name: string; logging: boolean }) =>
    cloudTrail.setLogging(instance, name, logging),
  )
}

export function useDeleteTrail(instance: string) {
  return useCloudTrailMutation(instance, (name: string) => cloudTrail.deleteTrail(instance, name))
}

// --- ECR ---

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

// --- API Gateway ---

const apiGatewayKeys = {
  apis: (instance: string) => ["apigateway", instance, "apis"] as const,
  api: (instance: string, apiId: string) => ["apigateway", instance, "api", apiId] as const,
  routes: (instance: string, apiId: string) =>
    ["apigateway", instance, "api", apiId, "routes"] as const,
  integrations: (instance: string, apiId: string) =>
    ["apigateway", instance, "api", apiId, "integrations"] as const,
  stages: (instance: string, apiId: string) =>
    ["apigateway", instance, "api", apiId, "stages"] as const,
  deployments: (instance: string, apiId: string) =>
    ["apigateway", instance, "api", apiId, "deployments"] as const,
}

/** Every API on an instance. */
export function useApiGatewayApis(instance: string) {
  return useQuery({
    queryKey: apiGatewayKeys.apis(instance),
    queryFn: () => apiGateway.listApis(instance),
  })
}

/** One API, by its ID. */
export function useApiGatewayApi(instance: string, apiId: string) {
  return useQuery({
    queryKey: apiGatewayKeys.api(instance, apiId),
    queryFn: () => apiGateway.getApi(instance, apiId),
  })
}

/** Creates an HTTP API, and with defaultStage its $default stage; resolves to its ID. */
export function useCreateApiGatewayApi(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (api: NewApiGatewayApi) => apiGateway.createApi(instance, api),
    onSettled: () => qc.invalidateQueries({ queryKey: apiGatewayKeys.apis(instance) }),
  })
}

/** Deletes an API. Only the list is refetched: the deleted API's own views would only fail. */
export function useDeleteApiGatewayApi(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (apiId: string) => apiGateway.deleteApi(instance, apiId),
    onSettled: () => qc.invalidateQueries({ queryKey: apiGatewayKeys.apis(instance) }),
  })
}

/** Every route of an API. */
export function useApiRoutes(instance: string, apiId: string) {
  return useQuery({
    queryKey: apiGatewayKeys.routes(instance, apiId),
    queryFn: () => apiGateway.listRoutes(instance, apiId),
  })
}

/**
 * Creates a route. A stage that deploys on its own gets a new deployment, so
 * all of the API refetches.
 */
export function useCreateApiRoute(instance: string, apiId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (route: ApiRouteInput) => apiGateway.createRoute(instance, apiId, route),
    onSettled: () => qc.invalidateQueries({ queryKey: apiGatewayKeys.api(instance, apiId) }),
  })
}

/** Changes a route's key and integration; all of the API refetches. */
export function useUpdateApiRoute(instance: string, apiId: string, routeId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (route: ApiRouteInput) => apiGateway.updateRoute(instance, apiId, routeId, route),
    onSettled: () => qc.invalidateQueries({ queryKey: apiGatewayKeys.api(instance, apiId) }),
  })
}

/** Deletes a route; all of the API refetches. */
export function useDeleteApiRoute(instance: string, apiId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (routeId: string) => apiGateway.deleteRoute(instance, apiId, routeId),
    onSettled: () => qc.invalidateQueries({ queryKey: apiGatewayKeys.api(instance, apiId) }),
  })
}

/** Every integration of an API. */
export function useApiIntegrations(instance: string, apiId: string) {
  return useQuery({
    queryKey: apiGatewayKeys.integrations(instance, apiId),
    queryFn: () => apiGateway.listIntegrations(instance, apiId),
  })
}

/** Creates an integration, and for a function maybe its permission; all of the API refetches. */
export function useCreateApiIntegration(instance: string, apiId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (integration: NewApiIntegration) =>
      apiGateway.createIntegration(instance, apiId, integration),
    onSettled: () => qc.invalidateQueries({ queryKey: apiGatewayKeys.api(instance, apiId) }),
  })
}

/** Deletes an integration no route uses; all of the API refetches. */
export function useDeleteApiIntegration(instance: string, apiId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (integrationId: string) =>
      apiGateway.deleteIntegration(instance, apiId, integrationId),
    onSettled: () => qc.invalidateQueries({ queryKey: apiGatewayKeys.api(instance, apiId) }),
  })
}

/** Every stage of an API. */
export function useApiStages(instance: string, apiId: string) {
  return useQuery({
    queryKey: apiGatewayKeys.stages(instance, apiId),
    queryFn: () => apiGateway.listStages(instance, apiId),
  })
}

/** Creates a stage; one that deploys on its own gets a deployment, so all of the API refetches. */
export function useCreateApiStage(instance: string, apiId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (stage: { name: string; autoDeploy: boolean }) =>
      apiGateway.createStage(instance, apiId, stage),
    onSettled: () => qc.invalidateQueries({ queryKey: apiGatewayKeys.api(instance, apiId) }),
  })
}

/** Deletes a stage; all of the API refetches. */
export function useDeleteApiStage(instance: string, apiId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (stage: string) => apiGateway.deleteStage(instance, apiId, stage),
    onSettled: () => qc.invalidateQueries({ queryKey: apiGatewayKeys.api(instance, apiId) }),
  })
}

/** Every deployment of an API. */
export function useApiDeployments(instance: string, apiId: string) {
  return useQuery({
    queryKey: apiGatewayKeys.deployments(instance, apiId),
    queryFn: () => apiGateway.listDeployments(instance, apiId),
  })
}

/** Deploys the API as it is now to a stage; all of the API refetches. */
export function useDeployApiStage(instance: string, apiId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ stage, description }: { stage: string; description?: string }) =>
      apiGateway.deployStage(instance, apiId, stage, description),
    onSettled: () => qc.invalidateQueries({ queryKey: apiGatewayKeys.api(instance, apiId) }),
  })
}

// --- ACM ---

const acmKeys = {
  certificates: (instance: string) => ["acm", instance, "certificates"] as const,
  certificate: (instance: string, id: string) => ["acm", instance, "certificates", id] as const,
  pem: (instance: string, id: string) => ["acm", instance, "certificates", id, "pem"] as const,
  tags: (instance: string, id: string) => ["acm", instance, "certificates", id, "tags"] as const,
}

/** Every certificate on an instance; polls while one is waiting for validation. */
export function useAcmCertificates(instance: string) {
  return useQuery({
    queryKey: acmKeys.certificates(instance),
    queryFn: () => acm.listCertificates(instance),
    refetchInterval: (q) =>
      q.state.data?.some((c) => c.status === "PENDING_VALIDATION") ? 3_000 : false,
  })
}

/** One certificate, by its ID; polls while it's waiting for validation. */
export function useAcmCertificate(instance: string, id: string) {
  return useQuery({
    queryKey: acmKeys.certificate(instance, id),
    queryFn: () => acm.describeCertificate(instance, id),
    refetchInterval: (q) => (q.state.data?.status === "PENDING_VALIDATION" ? 3_000 : false),
  })
}

/** A certificate's PEM text and chain; ACM refuses until it's issued, so there's no retry. */
export function useAcmCertificatePem(instance: string, id: string, arn: string) {
  return useQuery({
    queryKey: acmKeys.pem(instance, id),
    queryFn: () => acm.getCertificatePem(instance, arn),
    retry: false,
  })
}

/** Requests a public certificate validated by DNS; resolves to its ID. */
export function useRequestAcmCertificate(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (request: AcmNewCertificate) => acm.requestCertificate(instance, request),
    onSettled: () => qc.invalidateQueries({ queryKey: acmKeys.certificates(instance) }),
  })
}

/**
 * Imports a certificate and its private key; resolves to its ID. gcTime 0
 * drops the mutation, private key and all, as soon as the form resets it.
 */
export function useImportAcmCertificate(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (pems: AcmImport) => acm.importCertificate(instance, pems),
    gcTime: 0,
    onSettled: () => qc.invalidateQueries({ queryKey: acmKeys.certificates(instance) }),
  })
}

/** Deletes a certificate. Only the list is refetched: its own page would only fail. */
export function useDeleteAcmCertificate(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (arn: string) => acm.deleteCertificate(instance, arn),
    onSettled: () =>
      qc.invalidateQueries({ queryKey: acmKeys.certificates(instance), exact: true }),
  })
}

/** Renews a private certificate. */
export function useRenewAcmCertificate(instance: string, id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (arn: string) => acm.renewCertificate(instance, arn),
    onSettled: () => qc.invalidateQueries({ queryKey: acmKeys.certificate(instance, id) }),
  })
}

/** Adds a certificate's DNS validation records to Route 53; resolves to the zones' names. */
export function usePublishAcmValidationRecords(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (certificate: AcmCertificateDetails) =>
      acm.publishValidationRecords(instance, certificate),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["route53", instance] })
      qc.invalidateQueries({ queryKey: acmKeys.certificates(instance) })
    },
  })
}

/** A certificate's tags. */
export function useAcmTags(instance: string, id: string, arn: string) {
  return useQuery({
    queryKey: acmKeys.tags(instance, id),
    queryFn: () => acm.listTags(instance, arn),
  })
}

/** Adds a tag to a certificate, or changes its value. */
export function useAddAcmTag(instance: string, id: string, arn: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (tag: AcmTag) => acm.addTag(instance, arn, tag),
    onSettled: () => qc.invalidateQueries({ queryKey: acmKeys.tags(instance, id) }),
  })
}

/** Removes a tag from a certificate by its key. */
export function useRemoveAcmTag(instance: string, id: string, arn: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (key: string) => acm.removeTag(instance, arn, key),
    onSettled: () => qc.invalidateQueries({ queryKey: acmKeys.tags(instance, id) }),
  })
}

// --- Lambda ---

const lambdaKeys = {
  all: (instance: string) => ["lambda", instance] as const,
  functions: (instance: string) => ["lambda", instance, "functions"] as const,
  function: (instance: string, name: string) => ["lambda", instance, "function", name] as const,
  versions: (instance: string, name: string) =>
    ["lambda", instance, "function", name, "versions"] as const,
  aliases: (instance: string, name: string) =>
    ["lambda", instance, "function", name, "aliases"] as const,
  mappings: (instance: string, name: string) =>
    ["lambda", instance, "function", name, "mappings"] as const,
}

/** How often to look again while a function or mapping is changing state. */
const lambdaSettlingPollMs = 2_000

/** Event source mapping states that last only until Lambda finishes a change. */
const lambdaMappingTransitions = ["Creating", "Enabling", "Disabling", "Updating", "Deleting"]

/** Every Lambda function on an instance, by name. */
export function useFunctions(instance: string) {
  return useQuery({
    queryKey: lambdaKeys.functions(instance),
    queryFn: () => lambda.listFunctions(instance),
  })
}

/** One function and its code; polled while it's being created or updated. */
export function useLambdaFunction(instance: string, name: string) {
  return useQuery({
    queryKey: lambdaKeys.function(instance, name),
    queryFn: () => lambda.getFunction(instance, name),
    refetchInterval: (q) =>
      q.state.data && lambdaIsSettling(q.state.data) ? lambdaSettlingPollMs : false,
  })
}

/** Any change to a function refreshes every Lambda view of the instance. */
function useLambdaMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: lambdaKeys.all(instance) }),
  })
}

/** Creates a function and waits until it can be invoked. */
export function useCreateFunction(instance: string) {
  return useLambdaMutation(instance, (fn: LambdaNewFunction) => lambda.createFunction(instance, fn))
}

export function useDeleteFunction(instance: string) {
  return useLambdaMutation(instance, (name: string) => lambda.deleteFunction(instance, name))
}

/** Changes a function's settings and waits until the update is done. */
export function useUpdateFunctionConfiguration(instance: string, name: string) {
  return useLambdaMutation(instance, (change: LambdaConfigurationChange) =>
    lambda.updateConfiguration(instance, name, change),
  )
}

/** Replaces a function's code and waits until the update is done. */
export function useUpdateFunctionCode(instance: string, name: string) {
  return useLambdaMutation(instance, (code: LambdaCode) => lambda.updateCode(instance, name, code))
}

/** Invokes a function with an event; nothing to refresh, since invoking changes no setting. */
export function useInvokeFunction(instance: string, name: string) {
  return useMutation({
    mutationFn: ({ event, qualifier }: { event: string; qualifier?: string }) =>
      lambda.invoke(instance, name, event, qualifier),
  })
}

export function useFunctionVersions(instance: string, name: string) {
  return useQuery({
    queryKey: lambdaKeys.versions(instance, name),
    queryFn: () => lambda.listVersions(instance, name),
  })
}

export function usePublishFunctionVersion(instance: string, name: string) {
  return useLambdaMutation(instance, (description: string) =>
    lambda.publishVersion(instance, name, description),
  )
}

export function useFunctionAliases(instance: string, name: string) {
  return useQuery({
    queryKey: lambdaKeys.aliases(instance, name),
    queryFn: () => lambda.listAliases(instance, name),
  })
}

export function useCreateFunctionAlias(instance: string, name: string) {
  return useLambdaMutation(
    instance,
    (alias: { name: string; version: string; description: string }) =>
      lambda.createAlias(instance, name, alias),
  )
}

export function useDeleteFunctionAlias(instance: string, name: string) {
  return useLambdaMutation(instance, (alias: string) => lambda.deleteAlias(instance, name, alias))
}

/** A function's event source mappings; polled while one is changing state. */
export function useEventSourceMappings(instance: string, name: string) {
  return useQuery({
    queryKey: lambdaKeys.mappings(instance, name),
    queryFn: () => lambda.listEventSourceMappings(instance, name),
    refetchInterval: (q) =>
      q.state.data?.some((m) => lambdaMappingTransitions.includes(m.state))
        ? lambdaSettlingPollMs
        : false,
  })
}

export function useCreateSqsMapping(instance: string, name: string) {
  return useLambdaMutation(instance, ({ queueUrl, batchSize }: LambdaSqsMappingRequest) =>
    lambda.createSqsMapping(instance, name, queueUrl, batchSize),
  )
}

export function useSetMappingEnabled(instance: string) {
  return useLambdaMutation(instance, ({ uuid, enabled }: { uuid: string; enabled: boolean }) =>
    lambda.setMappingEnabled(instance, uuid, enabled),
  )
}

export function useDeleteMapping(instance: string) {
  return useLambdaMutation(instance, (uuid: string) => lambda.deleteMapping(instance, uuid))
}

/** Creates the basic Lambda execution role; IAM's views are refreshed too. */
export function useCreateLambdaBasicRole(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => lambda.createBasicRole(instance),
    onSettled: () => qc.invalidateQueries({ queryKey: ["iam", instance] }),
  })
}

/** Lets a function's role read SQS queues; IAM's views are refreshed too. */
export function useGrantLambdaSqsAccess(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (roleArn: string) => lambda.grantSqsAccess(instance, roleArn),
    onSettled: () => qc.invalidateQueries({ queryKey: ["iam", instance] }),
  })
}

// --- CloudFront Functions and KeyValueStore ---

const cfFunctionKeys = {
  all: (instance: string) => ["cloudfront", instance, "functions"] as const,
  list: (instance: string) => ["cloudfront", instance, "functions", "list"] as const,
  function: (instance: string, name: string) =>
    ["cloudfront", instance, "functions", "function", name] as const,
  code: (instance: string, name: string, stage: CfFunctionStage) =>
    ["cloudfront", instance, "functions", "function", name, "code", stage] as const,
}

const kvsKeys = {
  all: (instance: string) => ["cloudfrontkeyvaluestore", instance] as const,
  stores: (instance: string) => ["cloudfrontkeyvaluestore", instance, "stores"] as const,
  store: (instance: string, name: string) =>
    ["cloudfrontkeyvaluestore", instance, "store", name] as const,
  contents: (instance: string, arn: string) =>
    ["cloudfrontkeyvaluestore", instance, "contents", arn] as const,
  keys: (instance: string, arn: string) =>
    ["cloudfrontkeyvaluestore", instance, "keys", arn] as const,
}

/** How often to look again while a key value store is being provisioned. */
const kvsProvisioningPollMs = 2_000

/** Whether a store is still being provisioned, so its status will change on its own. */
function kvsIsProvisioning(store: KvsStore): boolean {
  return store.status === "PROVISIONING"
}

/** Every CloudFront function on an instance, with both stages in one row. */
export function useCfFunctions(instance: string) {
  return useQuery({
    queryKey: cfFunctionKeys.list(instance),
    queryFn: () => cfFunctions.list(instance),
  })
}

/** One function's configuration and both stages' versions. */
export function useCfFunction(instance: string, name: string) {
  return useQuery({
    queryKey: cfFunctionKeys.function(instance, name),
    queryFn: () => cfFunctions.describe(instance, name),
  })
}

/** A stage's code as text. */
export function useCfFunctionCode(instance: string, name: string, stage: CfFunctionStage) {
  return useQuery({
    queryKey: cfFunctionKeys.code(instance, name, stage),
    queryFn: () => cfFunctions.getCode(instance, name, stage),
  })
}

/** Any change to a function refreshes every CloudFront Functions view of the instance. */
function useCfFunctionMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: cfFunctionKeys.all(instance) }),
  })
}

export function useCreateCfFunction(instance: string) {
  return useCfFunctionMutation(instance, (fn: CfFunctionNew) => cfFunctions.create(instance, fn))
}

/** Saves new code (and store association) to the DEVELOPMENT stage. */
export function useUpdateCfFunction(instance: string) {
  return useCfFunctionMutation(
    instance,
    ({
      fn,
      code,
      keyValueStoreArn,
    }: {
      fn: CfFunctionDetails
      code: string
      keyValueStoreArn?: string
    }) => cfFunctions.update(instance, fn, { code, keyValueStoreArn }),
  )
}

export function usePublishCfFunction(instance: string) {
  return useCfFunctionMutation(instance, ({ name, etag }: { name: string; etag: string }) =>
    cfFunctions.publish(instance, name, etag),
  )
}

export function useDeleteCfFunction(instance: string) {
  return useCfFunctionMutation(instance, (name: string) => cfFunctions.delete(instance, name))
}

/** Runs a function over a test event; nothing to refresh, since a test changes nothing. */
export function useTestCfFunction(instance: string, name: string) {
  return useMutation({
    mutationFn: ({ stage, event }: { stage: CfFunctionStage; event: string }) =>
      cfFunctions.test(instance, name, stage, event),
  })
}

/** Every key value store; polled while one is being provisioned. */
export function useKeyValueStores(instance: string) {
  return useQuery({
    queryKey: kvsKeys.stores(instance),
    queryFn: () => keyValueStores.list(instance),
    refetchInterval: (q) => (q.state.data?.some(kvsIsProvisioning) ? kvsProvisioningPollMs : false),
  })
}

/** One store, by name; polled while it's being provisioned. */
export function useKeyValueStore(instance: string, name: string) {
  return useQuery({
    queryKey: kvsKeys.store(instance, name),
    queryFn: () => keyValueStores.describe(instance, name),
    refetchInterval: (q) =>
      q.state.data && kvsIsProvisioning(q.state.data) ? kvsProvisioningPollMs : false,
  })
}

/** A store's item count and size, from the data plane; only once it's READY. */
export function useKeyValueStoreContents(instance: string, arn: string, enabled: boolean) {
  return useQuery({
    queryKey: kvsKeys.contents(instance, arn),
    queryFn: () => keyValueStores.contents(instance, arn),
    enabled,
  })
}

/** Every key in a store with its value; only once it's READY. */
export function useKvsKeys(instance: string, arn: string, enabled: boolean) {
  return useQuery({
    queryKey: kvsKeys.keys(instance, arn),
    queryFn: () => keyValueStores.listKeys(instance, arn),
    enabled,
  })
}

/** Any change to a store or its keys refreshes every key value store view of the instance. */
function useKvsMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: kvsKeys.all(instance) }),
  })
}

export function useCreateKeyValueStore(instance: string) {
  return useKvsMutation(instance, (store: { name: string; comment: string }) =>
    keyValueStores.create(instance, store),
  )
}

export function useDeleteKeyValueStore(instance: string) {
  return useKvsMutation(instance, (name: string) => keyValueStores.delete(instance, name))
}

export function usePutKvsKey(instance: string, arn: string) {
  return useKvsMutation(instance, (entry: KvsKey) => keyValueStores.putKey(instance, arn, entry))
}

export function useDeleteKvsKey(instance: string, arn: string) {
  return useKvsMutation(instance, (key: string) => keyValueStores.deleteKey(instance, arn, key))
}

export function useUpdateKvsKeys(instance: string, arn: string) {
  return useKvsMutation(instance, ({ puts, deletes }: { puts: KvsKey[]; deletes: string[] }) =>
    keyValueStores.updateKeys(instance, arn, puts, deletes),
  )
}

// --- WAF ---

const wafKeys = {
  all: (instance: string) => ["waf", instance] as const,
  webAcls: (instance: string, scope: WafScope) => ["waf", instance, "acls", scope] as const,
  webAcl: (instance: string, id: string) => ["waf", instance, "acl", id] as const,
  associations: (instance: string, arn: string) =>
    ["waf", instance, "acl", "associations", arn] as const,
  samples: (instance: string, arn: string, metricName: string) =>
    ["waf", instance, "acl", "samples", arn, metricName] as const,
  managedRuleGroups: (instance: string, scope: WafScope) =>
    ["waf", instance, "managed", scope] as const,
  ipSets: (instance: string, scope: WafScope) => ["waf", instance, "ipsets", scope] as const,
}

/** A WAF change; every WAF view refetches once it settles. */
function useWafMutation<T, R>(instance: string, run: (vars: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: run,
    onSettled: () => qc.invalidateQueries({ queryKey: wafKeys.all(instance) }),
  })
}

/** Every web ACL in a scope. */
export function useWafWebAcls(instance: string, scope: WafScope) {
  return useQuery({
    queryKey: wafKeys.webAcls(instance, scope),
    queryFn: () => waf.listWebAcls(instance, scope),
  })
}

/** One web ACL, by its ID, in whichever scope holds it. */
export function useWafWebAcl(instance: string, id: string) {
  return useQuery({
    queryKey: wafKeys.webAcl(instance, id),
    queryFn: () => waf.getWebAcl(instance, id),
  })
}

/** Creates a web ACL; resolves to its ID. */
export function useCreateWafWebAcl(instance: string) {
  return useWafMutation(instance, (acl: WafNewWebAcl) => waf.createWebAcl(instance, acl))
}

export function useDeleteWafWebAcl(instance: string) {
  return useWafMutation(instance, (ref: WafWebAclRef) => waf.deleteWebAcl(instance, ref))
}

/** Adds a rule, or replaces the rule named in replacing. */
export function usePutWafRule(instance: string, ref: WafWebAclRef) {
  return useWafMutation(
    instance,
    ({ rule, replacing }: { rule: Record<string, unknown>; replacing?: string }) =>
      waf.putRule(instance, ref, rule, replacing),
  )
}

export function useDeleteWafRule(instance: string, ref: WafWebAclRef) {
  return useWafMutation(instance, (name: string) => waf.deleteRule(instance, ref, name))
}

/** The managed rule groups a web ACL in a scope can run. */
export function useWafManagedRuleGroups(instance: string, scope: WafScope) {
  return useQuery({
    queryKey: wafKeys.managedRuleGroups(instance, scope),
    queryFn: () => waf.listManagedRuleGroups(instance, scope),
  })
}

/** The resources a web ACL is in front of. */
export function useWafAssociations(instance: string, arn: string) {
  return useQuery({
    queryKey: wafKeys.associations(instance, arn),
    queryFn: () => waf.listAssociations(instance, arn),
  })
}

export function useAssociateWafWebAcl(instance: string, aclArn: string) {
  return useWafMutation(instance, (resourceArn: string) =>
    waf.associate(instance, aclArn, resourceArn),
  )
}

export function useDisassociateWafWebAcl(instance: string) {
  return useWafMutation(instance, (resourceArn: string) => waf.disassociate(instance, resourceArn))
}

/** The requests sampled for one metric name over the last three hours. */
export function useWafSampledRequests(
  instance: string,
  acl: { scope: WafScope; arn: string },
  metricName: string,
) {
  return useQuery({
    queryKey: wafKeys.samples(instance, acl.arn, metricName),
    queryFn: () => waf.sampledRequests(instance, acl, metricName),
  })
}

/** Every IP set in a scope, with its addresses. */
export function useWafIpSets(instance: string, scope: WafScope) {
  return useQuery({
    queryKey: wafKeys.ipSets(instance, scope),
    queryFn: () => waf.listIpSets(instance, scope),
  })
}

/** Creates an IP set; resolves to its ID. */
export function useCreateWafIpSet(instance: string) {
  return useWafMutation(instance, (ipSet: WafNewIpSet) => waf.createIpSet(instance, ipSet))
}

export function useSetWafIpSetAddresses(instance: string) {
  return useWafMutation(
    instance,
    ({ ipSet, addresses }: { ipSet: WafIpSet; addresses: string[] }) =>
      waf.setIpSetAddresses(instance, ipSet, addresses),
  )
}

export function useDeleteWafIpSet(instance: string) {
  return useWafMutation(instance, (ipSet: WafIpSet) => waf.deleteIpSet(instance, ipSet))
}

// --- CloudFront ---

const distributionKeys = {
  all: (instance: string) => ["cloudfront", instance, "distributions"] as const,
  list: (instance: string) => ["cloudfront", instance, "distributions", "list"] as const,
  one: (instance: string, id: string) => ["cloudfront", instance, "distributions", id] as const,
  invalidations: (instance: string, id: string) =>
    ["cloudfront", instance, "distributions", id, "invalidations"] as const,
  liveFunctions: (instance: string) =>
    ["cloudfront", instance, "distributions", "live-functions"] as const,
  cachePolicies: (instance: string) =>
    ["cloudfront", instance, "distributions", "cache-policies"] as const,
}

/** How often a view refetches while a change propagates; on an instance it takes moments. */
const distributionSettlingPollMs = 1_000

/** Every distribution, refetched while any change of one is still propagating. */
export function useDistributions(instance: string) {
  return useQuery({
    queryKey: distributionKeys.list(instance),
    queryFn: () => cloudFront.listDistributions(instance),
    refetchInterval: (q) =>
      q.state.data?.some((d) => d.status !== "Deployed") ? distributionSettlingPollMs : false,
  })
}

/** One distribution, refetched while its last change is still propagating. */
export function useDistribution(instance: string, id: string) {
  return useQuery({
    queryKey: distributionKeys.one(instance, id),
    queryFn: () => cloudFront.getDistribution(instance, id),
    refetchInterval: (q) =>
      q.state.data && q.state.data.status !== "Deployed" ? distributionSettlingPollMs : false,
  })
}

/** Any change to a distribution refreshes every distribution view of the instance. */
function useDistributionMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: distributionKeys.all(instance) }),
  })
}

/** Creates a distribution; resolves to its ID, and the bucket policy's error if it failed. */
export function useCreateDistribution(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (distribution: NewDistribution) =>
      cloudFront.createDistribution(instance, distribution),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: distributionKeys.all(instance) })
      // The bucket policy may have changed.
      void qc.invalidateQueries({ queryKey: ["s3", instance] })
    },
  })
}

/**
 * Disables a distribution if needed, waits until it is deployed, then deletes
 * it. Only the list is refetched: the deleted distribution's own views would only fail.
 */
export function useDeleteDistribution(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (args: { id: string; onStep: (step: DistributionDeleteStep) => void }) =>
      cloudFront.deleteDistribution(instance, args.id, args.onStep),
    onSettled: () => qc.invalidateQueries({ queryKey: distributionKeys.list(instance) }),
  })
}

/** Enables or disables a distribution. */
export function useSetDistributionEnabled(instance: string, id: string) {
  return useDistributionMutation(instance, (enabled: boolean) =>
    cloudFront.setEnabled(instance, id, enabled),
  )
}

/** Replaces the functions a distribution's default cache behavior runs. */
export function useSetDistributionFunctions(instance: string, id: string) {
  return useDistributionMutation(instance, (functions: DistributionFunctionAssociation[]) =>
    cloudFront.setDefaultBehaviorFunctions(instance, id, functions),
  )
}

/** Sets or removes the web ACL that protects a distribution. */
export function useSetDistributionWebAcl(instance: string, id: string) {
  return useDistributionMutation(instance, (webAclId: string) =>
    cloudFront.setWebAcl(instance, id, webAclId),
  )
}

/** A distribution's invalidations, refetched while any is still in progress. */
export function useDistributionInvalidations(instance: string, id: string) {
  return useQuery({
    queryKey: distributionKeys.invalidations(instance, id),
    queryFn: () => cloudFront.listInvalidations(instance, id),
    refetchInterval: (q) =>
      q.state.data?.some((i) => i.status !== "Completed") ? distributionSettlingPollMs : false,
  })
}

/** Creates an invalidation for the given paths. */
export function useCreateDistributionInvalidation(instance: string, id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (paths: string[]) => cloudFront.createInvalidation(instance, id, paths),
    onSettled: () =>
      qc.invalidateQueries({ queryKey: distributionKeys.invalidations(instance, id) }),
  })
}

/** Every CloudFront Function's LIVE stage, for attaching to a cache behavior. */
export function useDistributionLiveFunctions(instance: string) {
  return useQuery({
    queryKey: distributionKeys.liveFunctions(instance),
    queryFn: () => cloudFront.listLiveFunctions(instance),
  })
}

/** Every cache policy, for naming the ones cache behaviors use. */
export function useDistributionCachePolicies(instance: string) {
  return useQuery({
    queryKey: distributionKeys.cachePolicies(instance),
    queryFn: () => cloudFront.listCachePolicies(instance),
  })
}

// --- RDS ---

const rdsKeys = {
  all: (instance: string) => ["rds", instance] as const,
  databases: (instance: string) => ["rds", instance, "databases"] as const,
  database: (instance: string, identifier: string) =>
    ["rds", instance, "database", identifier] as const,
  snapshots: (instance: string, identifier: string) =>
    ["rds", instance, "database", identifier, "snapshots"] as const,
  events: (instance: string, identifier: string) =>
    ["rds", instance, "database", identifier, "events"] as const,
  engineVersions: (instance: string, engine: RdsEngine) =>
    ["rds", instance, "engine-versions", engine] as const,
}

/** How often to look again while a DB instance or snapshot is changing state. */
const rdsSettlingPollMs = 1_000

/** Every DB instance on an instance; polled while any of them is changing state. */
export function useDbInstances(instance: string) {
  return useQuery({
    queryKey: rdsKeys.databases(instance),
    queryFn: () => rds.listDbInstances(instance),
    refetchInterval: (q) => (q.state.data?.some(dbIsSettling) ? rdsSettlingPollMs : false),
  })
}

/** One DB instance; polled while it's changing state. */
export function useDbInstance(instance: string, identifier: string) {
  return useQuery({
    queryKey: rdsKeys.database(instance, identifier),
    queryFn: () => rds.getDbInstance(instance, identifier),
    refetchInterval: (q) =>
      q.state.data && dbIsSettling(q.state.data) ? rdsSettlingPollMs : false,
  })
}

/** An engine's versions, newest first. */
export function useDbEngineVersions(instance: string, engine: RdsEngine) {
  return useQuery({
    queryKey: rdsKeys.engineVersions(instance, engine),
    queryFn: () => rds.listEngineVersions(instance, engine),
    staleTime: Number.POSITIVE_INFINITY,
  })
}

/** One DB instance's snapshots; polled while any is being taken. */
export function useDbSnapshots(instance: string, identifier: string) {
  return useQuery({
    queryKey: rdsKeys.snapshots(instance, identifier),
    queryFn: () => rds.listSnapshots(instance, identifier),
    refetchInterval: (q) => (q.state.data?.some(dbSnapshotIsSettling) ? rdsSettlingPollMs : 10_000),
  })
}

/** One DB instance's events over the last day. */
export function useDbEvents(instance: string, identifier: string) {
  return useQuery({
    queryKey: rdsKeys.events(instance, identifier),
    queryFn: () => rds.listEvents(instance, identifier),
    refetchInterval: 5_000,
  })
}

/** Any change in RDS refreshes every RDS view of the instance. */
function useRdsMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: rdsKeys.all(instance) }),
  })
}

/**
 * Creates a DB instance. Its variables can hold a typed password, so gcTime 0
 * drops them as soon as the form resets the mutation or unmounts.
 */
export function useCreateDbInstance(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (db: DbNewInstance) => rds.createDbInstance(instance, db),
    onSettled: () => qc.invalidateQueries({ queryKey: rdsKeys.all(instance) }),
    gcTime: 0,
  })
}

/** Modifies a DB instance. */
export function useModifyDbInstance(instance: string, identifier: string) {
  return useRdsMutation(instance, (change: DbModification) =>
    rds.modifyDbInstance(instance, identifier, change),
  )
}

/** Turns a DB instance's deletion protection off at once. */
export function useTurnOffDeletionProtection(instance: string) {
  return useRdsMutation(instance, (identifier: string) =>
    rds.turnOffDeletionProtection(instance, identifier),
  )
}

/** Deletes a DB instance, with or without a final snapshot. */
export function useDeleteDbInstance(instance: string) {
  return useRdsMutation(
    instance,
    ({ identifier, deletion }: { identifier: string; deletion: DbDeletion }) =>
      rds.deleteDbInstance(instance, identifier, deletion),
  )
}

/** Stops a DB instance. */
export function useStopDbInstance(instance: string) {
  return useRdsMutation(instance, (identifier: string) => rds.stopDbInstance(instance, identifier))
}

/** Starts a stopped DB instance. */
export function useStartDbInstance(instance: string) {
  return useRdsMutation(instance, (identifier: string) => rds.startDbInstance(instance, identifier))
}

/** Reboots a DB instance. */
export function useRebootDbInstance(instance: string) {
  return useRdsMutation(instance, (identifier: string) =>
    rds.rebootDbInstance(instance, identifier),
  )
}

/** Takes a manual snapshot of a DB instance. */
export function useCreateDbSnapshot(instance: string, identifier: string) {
  return useRdsMutation(instance, (snapshot: string) =>
    rds.createSnapshot(instance, identifier, snapshot),
  )
}

/** Deletes a manual snapshot. */
export function useDeleteDbSnapshot(instance: string) {
  return useRdsMutation(instance, (snapshot: string) => rds.deleteSnapshot(instance, snapshot))
}

/** Restores a snapshot to a new DB instance. */
export function useRestoreDbSnapshot(instance: string) {
  return useRdsMutation(
    instance,
    ({ snapshot, identifier }: { snapshot: string; identifier: string }) =>
      rds.restoreSnapshot(instance, snapshot, identifier),
  )
}

// --- VPC ---

const vpcKeys = {
  all: (instance: string) => ["vpc", instance] as const,
  vpcs: (instance: string) => ["vpc", instance, "vpcs"] as const,
  vpc: (instance: string, vpcId: string) => ["vpc", instance, "vpc", vpcId] as const,
  subnets: (instance: string, vpcId: string) => ["vpc", instance, "vpc", vpcId, "subnets"] as const,
  routeTables: (instance: string, vpcId: string) =>
    ["vpc", instance, "vpc", vpcId, "routeTables"] as const,
  internetGateways: (instance: string, vpcId: string) =>
    ["vpc", instance, "vpc", vpcId, "internetGateways"] as const,
  zones: (instance: string) => ["vpc", instance, "zones"] as const,
  securityGroups: (instance: string, vpcId: string | undefined) =>
    ["vpc", instance, "securityGroups", vpcId ?? "all"] as const,
  securityGroup: (instance: string, groupId: string) =>
    ["vpc", instance, "securityGroup", groupId] as const,
  rules: (instance: string, groupId: string) =>
    ["vpc", instance, "securityGroup", groupId, "rules"] as const,
}

/**
 * A VPC change. Subnets, routes, gateways and groups show up in several
 * views (counts, pickers), so every change refetches all of VPC.
 */
function useVpcMutation<I, O>(instance: string, mutationFn: (input: I) => Promise<O>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: vpcKeys.all(instance) }),
  })
}

/** Every VPC on an instance, with its DNS settings. */
export function useVpcs(instance: string) {
  return useQuery({
    queryKey: vpcKeys.vpcs(instance),
    queryFn: () => vpc.listVpcs(instance),
  })
}

/** One VPC, by ID. */
export function useVpc(instance: string, vpcId: string) {
  return useQuery({
    queryKey: vpcKeys.vpc(instance, vpcId),
    queryFn: () => vpc.getVpc(instance, vpcId),
  })
}

/** A VPC's subnets. */
export function useVpcSubnets(instance: string, vpcId: string) {
  return useQuery({
    queryKey: vpcKeys.subnets(instance, vpcId),
    queryFn: () => vpc.listSubnets(instance, vpcId),
  })
}

/** A VPC's route tables, the main one first. */
export function useVpcRouteTables(instance: string, vpcId: string) {
  return useQuery({
    queryKey: vpcKeys.routeTables(instance, vpcId),
    queryFn: () => vpc.listRouteTables(instance, vpcId),
  })
}

/** The internet gateways attached to a VPC. */
export function useVpcInternetGateways(instance: string, vpcId: string) {
  return useQuery({
    queryKey: vpcKeys.internetGateways(instance, vpcId),
    queryFn: () => vpc.listInternetGateways(instance, vpcId),
  })
}

/** The availability zones a subnet can be in. */
export function useAvailabilityZones(instance: string) {
  return useQuery({
    queryKey: vpcKeys.zones(instance),
    queryFn: () => vpc.listAvailabilityZones(instance),
  })
}

/** Every security group, or with vpcId only that VPC's. */
export function useSecurityGroups(instance: string, vpcId?: string) {
  return useQuery({
    queryKey: vpcKeys.securityGroups(instance, vpcId),
    queryFn: () => vpc.listSecurityGroups(instance, vpcId),
  })
}

/** One security group, by ID. */
export function useSecurityGroup(instance: string, groupId: string) {
  return useQuery({
    queryKey: vpcKeys.securityGroup(instance, groupId),
    queryFn: () => vpc.getSecurityGroup(instance, groupId),
  })
}

/** A security group's inbound and outbound rules. */
export function useSecurityGroupRules(instance: string, groupId: string) {
  return useQuery({
    queryKey: vpcKeys.rules(instance, groupId),
    queryFn: () => vpc.listSecurityGroupRules(instance, groupId),
  })
}

/** Creates a VPC; resolves to its ID. */
export function useCreateVpc(instance: string) {
  return useVpcMutation(instance, (input: { cidr: string; name: string; dnsHostnames: boolean }) =>
    vpc.createVpc(instance, input),
  )
}

/** Turns a VPC's DNS hostnames on or off. */
export function useSetVpcDnsHostnames(instance: string, vpcId: string) {
  return useVpcMutation(instance, (enabled: boolean) =>
    vpc.setDnsHostnames(instance, vpcId, enabled),
  )
}

/** Sets or removes an EC2 resource's Name tag. */
export function useSetEc2Name(instance: string) {
  return useVpcMutation(instance, ({ resourceId, name }: { resourceId: string; name: string }) =>
    vpc.setName(instance, resourceId, name),
  )
}

/** Deletes a VPC, and with cleanup its contents first, reporting each step. */
export function useDeleteVpc(instance: string) {
  return useVpcMutation(
    instance,
    (input: { vpcId: string; cleanup: boolean; onStep: (step: VpcDeleteStep) => void }) =>
      vpc.deleteVpc(instance, input.vpcId, input.cleanup, input.onStep),
  )
}

/** Creates a subnet; resolves to its ID. */
export function useCreateSubnet(instance: string) {
  return useVpcMutation(
    instance,
    (input: { vpcId: string; cidr: string; availabilityZone: string; name: string }) =>
      vpc.createSubnet(instance, input),
  )
}

/** Deletes a subnet. */
export function useDeleteSubnet(instance: string) {
  return useVpcMutation(instance, (subnetId: string) => vpc.deleteSubnet(instance, subnetId))
}

/** Creates a route table in a VPC; resolves to its ID. */
export function useCreateRouteTable(instance: string, vpcId: string) {
  return useVpcMutation(instance, (name: string) => vpc.createRouteTable(instance, vpcId, name))
}

/** Deletes a route table. */
export function useDeleteRouteTable(instance: string) {
  return useVpcMutation(instance, (routeTableId: string) =>
    vpc.deleteRouteTable(instance, routeTableId),
  )
}

/** Adds a route to an internet gateway. */
export function useCreateRoute(instance: string) {
  return useVpcMutation(
    instance,
    (input: { routeTableId: string; destination: string; gatewayId: string }) =>
      vpc.createRoute(instance, input),
  )
}

/** Deletes a route by its IPv4 destination. */
export function useDeleteRoute(instance: string) {
  return useVpcMutation(
    instance,
    ({ routeTableId, destination }: { routeTableId: string; destination: string }) =>
      vpc.deleteRoute(instance, routeTableId, destination),
  )
}

/** Associates a subnet with a route table. */
export function useAssociateRouteTable(instance: string) {
  return useVpcMutation(
    instance,
    ({ routeTableId, subnetId }: { routeTableId: string; subnetId: string }) =>
      vpc.associateRouteTable(instance, routeTableId, subnetId),
  )
}

/** Ends a subnet's route table association. */
export function useDisassociateRouteTable(instance: string) {
  return useVpcMutation(instance, (associationId: string) =>
    vpc.disassociateRouteTable(instance, associationId),
  )
}

/** Creates an internet gateway and attaches it to a VPC; resolves to its ID. */
export function useCreateInternetGateway(instance: string, vpcId: string) {
  return useVpcMutation(instance, (name: string) =>
    vpc.createInternetGateway(instance, vpcId, name),
  )
}

/** Detaches an internet gateway from a VPC and deletes it. */
export function useDeleteInternetGateway(instance: string, vpcId: string) {
  return useVpcMutation(instance, (gatewayId: string) =>
    vpc.deleteInternetGateway(instance, gatewayId, vpcId),
  )
}

/** Creates a security group; resolves to its ID. */
export function useCreateSecurityGroup(instance: string) {
  return useVpcMutation(instance, (input: { name: string; description: string; vpcId: string }) =>
    vpc.createSecurityGroup(instance, input),
  )
}

/** Deletes a security group. */
export function useDeleteSecurityGroup(instance: string) {
  return useVpcMutation(instance, (groupId: string) => vpc.deleteSecurityGroup(instance, groupId))
}

/** Adds an inbound or outbound rule to a security group. */
export function useAuthorizeSecurityGroupRule(instance: string, groupId: string) {
  return useVpcMutation(instance, (rule: VpcNewRule) => vpc.authorizeRule(instance, groupId, rule))
}

/** Removes one rule from a security group. */
export function useRevokeSecurityGroupRule(instance: string, groupId: string) {
  return useVpcMutation(instance, (rule: { id: string; egress: boolean }) =>
    vpc.revokeRule(instance, groupId, rule),
  )
}

// --- CloudFormation ---

const cfnKeys = {
  all: (instance: string) => ["cloudformation", instance] as const,
  stacks: (instance: string) => ["cloudformation", instance, "stacks"] as const,
  stack: (instance: string, stack: string) => ["cloudformation", instance, "stack", stack] as const,
  events: (instance: string, stack: string) =>
    ["cloudformation", instance, "stack", stack, "events"] as const,
  resources: (instance: string, stack: string) =>
    ["cloudformation", instance, "stack", stack, "resources"] as const,
  template: (instance: string, stack: string) =>
    ["cloudformation", instance, "stack", stack, "template"] as const,
  changeSets: (instance: string, stack: string) =>
    ["cloudformation", instance, "stack", stack, "change-sets"] as const,
  changeSet: (instance: string, stack: string, changeSet: string) =>
    ["cloudformation", instance, "stack", stack, "change-sets", changeSet] as const,
  drifts: (instance: string, stack: string) =>
    ["cloudformation", instance, "stack", stack, "drifts"] as const,
  coverage: (instance: string) => ["cloudformation", instance, "resource-type-coverage"] as const,
}

/** How often to look again while a stack or change set is changing. */
const cfnSettlingPollMs = 1_000

/** Whether a stack or change set status is one CloudFormation is still working through. */
export function stackIsSettling(status: string): boolean {
  return status.endsWith("_IN_PROGRESS") || status === "CREATE_PENDING"
}

/** Every stack on an instance, deleted ones included; polled while any is changing. */
export function useStacks(instance: string) {
  return useQuery({
    queryKey: cfnKeys.stacks(instance),
    queryFn: () => cloudFormation.listStacks(instance),
    refetchInterval: (q) =>
      q.state.data?.some((s) => stackIsSettling(s.status)) ? cfnSettlingPollMs : false,
  })
}

/** One stack; polled while it's changing. */
export function useStack(instance: string, stack: string) {
  return useQuery({
    queryKey: cfnKeys.stack(instance, stack),
    queryFn: () => cloudFormation.describeStack(instance, stack),
    refetchInterval: (q) =>
      q.state.data && stackIsSettling(q.state.data.status) ? cfnSettlingPollMs : false,
  })
}

/**
 * A stack's events, newest first, for the stack's current status: polled while
 * it's changing, and fetched again whenever the status changes.
 */
export function useStackEvents(instance: string, stack: string, status: string) {
  return useQuery({
    queryKey: [...cfnKeys.events(instance, stack), status],
    queryFn: () => cloudFormation.listEvents(instance, stack),
    refetchInterval: stackIsSettling(status) ? cfnSettlingPollMs : false,
    // Keep the rows shown while the next status's fetch runs.
    placeholderData: (previous) => previous,
  })
}

/**
 * A stack's resources, for the stack's current status: polled while it's
 * changing, and fetched again whenever the status changes.
 */
export function useStackResources(instance: string, stack: string, status: string) {
  return useQuery({
    queryKey: [...cfnKeys.resources(instance, stack), status],
    queryFn: () => cloudFormation.listResources(instance, stack),
    refetchInterval: stackIsSettling(status) ? cfnSettlingPollMs : false,
    placeholderData: (previous) => previous,
  })
}

/** A stack's template, as sent and as processed. */
export function useStackTemplate(instance: string, stack: string) {
  return useQuery({
    queryKey: cfnKeys.template(instance, stack),
    queryFn: () => cloudFormation.getTemplate(instance, stack),
  })
}

/** A stack's change sets; polled while one is being created. */
export function useStackChangeSets(instance: string, stack: string) {
  return useQuery({
    queryKey: cfnKeys.changeSets(instance, stack),
    queryFn: () => cloudFormation.listChangeSets(instance, stack),
    refetchInterval: (q) =>
      q.state.data?.some((c) => stackIsSettling(c.status)) ? cfnSettlingPollMs : false,
  })
}

/** One change set and its changes; polled while it's being created. */
export function useStackChangeSet(instance: string, stack: string, changeSet: string) {
  return useQuery({
    queryKey: cfnKeys.changeSet(instance, stack, changeSet),
    queryFn: () => cloudFormation.describeChangeSet(instance, stack, changeSet),
    refetchInterval: (q) =>
      q.state.data && stackIsSettling(q.state.data.status) ? cfnSettlingPollMs : false,
  })
}

/** What the last drift detection found for each of a stack's resources. */
export function useStackResourceDrifts(instance: string, stack: string) {
  return useQuery({
    queryKey: cfnKeys.drifts(instance, stack),
    queryFn: () => cloudFormation.resourceDrifts(instance, stack),
  })
}

/** The release's coverage of each resource type; null while the engine doesn't report it. */
export function useResourceTypeCoverage(instance: string) {
  return useQuery({
    queryKey: cfnKeys.coverage(instance),
    queryFn: () => cloudFormation.resourceTypeCoverage(instance),
    staleTime: Number.POSITIVE_INFINITY,
  })
}

/** Any change to a stack refreshes every CloudFormation view of the instance. */
function useCfnMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: cfnKeys.all(instance) }),
  })
}

/** Checks a template: its parameters, the capabilities it needs, or what's wrong with it. */
export function useValidateTemplate(instance: string) {
  return useMutation({
    mutationFn: (templateBody: string) => cloudFormation.validateTemplate(instance, templateBody),
  })
}

/** Starts creating a stack. */
export function useCreateStack(instance: string) {
  return useCfnMutation(instance, (stack: StackNew) => cloudFormation.createStack(instance, stack))
}

/** Starts deleting a stack, keeping the named resources when its delete failed before. */
export function useDeleteStack(instance: string) {
  return useCfnMutation(
    instance,
    ({ stack, retainResources }: { stack: string; retainResources?: string[] }) =>
      cloudFormation.deleteStack(instance, stack, retainResources),
  )
}

/** Creates a change set for a new template. */
export function useCreateChangeSet(instance: string) {
  return useCfnMutation(instance, (changeSet: StackChangeSetNew) =>
    cloudFormation.createChangeSet(instance, changeSet),
  )
}

/** Applies a change set to its stack. */
export function useExecuteChangeSet(instance: string, stack: string) {
  return useCfnMutation(instance, (changeSet: string) =>
    cloudFormation.executeChangeSet(instance, stack, changeSet),
  )
}

/** Discards a change set. */
export function useDeleteChangeSet(instance: string, stack: string) {
  return useCfnMutation(instance, (changeSet: string) =>
    cloudFormation.deleteChangeSet(instance, stack, changeSet),
  )
}

/** How long to wait for a drift detection before giving up. */
const cfnDriftTimeoutMs = 60_000

/** Detects drift on a stack and waits until the detection settles. */
export function useDetectStackDrift(instance: string, stack: string) {
  return useCfnMutation(instance, async (): Promise<StackDriftDetection> => {
    const id = await cloudFormation.detectDrift(instance, stack)
    const deadline = Date.now() + cfnDriftTimeoutMs
    while (true) {
      const detection = await cloudFormation.driftDetection(instance, id)
      if (detection.status !== "DETECTION_IN_PROGRESS") {
        return detection
      }
      if (Date.now() > deadline) {
        throw new Error("Drift detection didn't finish within a minute")
      }
      await new Promise((resolve) => setTimeout(resolve, cfnSettlingPollMs))
    }
  })
}
