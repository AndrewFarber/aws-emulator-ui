// The engine: every method the app calls, over the registry, the catalogs and
// the caller. The desktop app's main process holds one and calls request();
// nothing else reaches it.

import { join } from "node:path"

import { getTrustedRoot } from "@sigstore/tuf"

import { activeServices, regionWriteEvents } from "./calls/active.ts"
import { Caller } from "./calls/caller.ts"
import { presign } from "./calls/presign.ts"
import { checkRegion, homeRegions, regionFor, regions } from "./calls/regions.ts"
import { download, putText, readObject, upload } from "./calls/transfers.ts"
import { verifyAttestation } from "./catalog/attestation.ts"
import { downloadedCatalogs } from "./catalog/catalog.ts"
import { catalogPublisher, downloadCatalog } from "./catalog/download.ts"
import { CatalogStore } from "./catalog/store.ts"
import { checkAssembly, coverageLookup } from "./cdk/check.ts"
import { assemblyStacks, checkStackRegions, runDeployment } from "./cdk/deploy.ts"
import { stripAssembly } from "./cdk/strip.ts"
import { EngineError, toErrorData } from "./errors.ts"
import type { CallInstance } from "./inbox/capture.ts"
import { captureRegions, enabledAmong, Inbox, type InboxInstance } from "./inbox/inbox.ts"
import type { WatchdogCommand } from "./instances/process.ts"
import { type Instance, Registry } from "./instances/registry.ts"
import type {
  ActiveServiceList,
  AssemblyCheck,
  CatalogDownloadResult,
  DeployParams,
  DeployResult,
  Envelope,
  InstanceStatus,
  MethodName,
  Methods,
  Notifications,
  RegionParams,
  Topic,
} from "./protocol.ts"

export interface EngineOptions {
  /** AWS Emulator UI's version, for engine.hello. */
  version: string
  /** The folder of shipped catalogs, one per release. */
  catalogs: string
  /**
   * The app's own data folder: downloaded catalogs go in its
   * catalogs/ (downloadedCatalogs), and
   * Sigstore's trusted root, which verifies them, is cached in its sigstore/.
   * Without it, the engine downloads no catalogs.
   */
  appData?: string
  watchdog: WatchdogCommand
  /** How to run the deploy worker (src/cdk/deploy-worker.ts, or its bundle). */
  deployWorker: WatchdogCommand
  /** The aws-emulator binary; found on PATH when not given. */
  bin?: string
  /** The home folder whose ~/.aws/emulator holds the run folders. */
  home?: string
  /**
   * The folder holding the container image's Dockerfile, entrypoint and
   * release.json (the app's dist/container: src/engine/container, with src/engine/release.json
   * copied in by src/desktop/build.mjs). Without it, no instance runs in a container.
   */
  imageDir?: string
}

/** Sends one notification to the app. */
export type Notify = <N extends keyof Notifications>(method: N, params: Notifications[N]) => void

type Handlers = {
  [M in MethodName]: (params: Methods[M]["params"]) => Promise<Methods[M]["result"]>
}

export class Engine {
  readonly registry: Registry
  readonly store: CatalogStore
  private readonly caller: Caller
  private readonly options: EngineOptions
  private readonly notify: Notify
  /** Log subscriptions, by instance: each stops its listener. */
  private readonly subscriptions = new Map<string, () => void>()
  /** Catalog downloads in progress, by release: asking twice waits for the same one. */
  private readonly downloads = new Map<string, Promise<void>>()
  /** Each instance's captured messages, and the capture that takes them (rule 15). */
  private readonly inbox = new Inbox()
  /** Whether the containers an ended app left behind were removed (rule 17). */
  private orphansRemoved = false
  private readonly handlers: Handlers

  constructor(options: EngineOptions, notify: Notify) {
    this.options = options
    this.notify = notify
    this.registry = new Registry({
      watchdog: options.watchdog,
      bin: options.bin,
      home: options.home,
      imageDir: options.imageDir,
    })
    const downloaded = options.appData ? [downloadedCatalogs(options.appData)] : []
    this.store = new CatalogStore([options.catalogs, ...downloaded])
    this.caller = new Caller(this.registry, this.store)
    this.handlers = this.makeHandlers()
  }

  /** Runs a method. Errors come back as values: Electron's IPC keeps only plain data. */
  async request<M extends MethodName>(
    method: M,
    params: Methods[M]["params"],
  ): Promise<Envelope<Methods[M]["result"]>> {
    const handler = this.handlers[method] as
      | ((p: unknown) => Promise<Methods[M]["result"]>)
      | undefined
    if (!handler) {
      return { ok: false, error: { kind: "notFound", message: `no method ${method}` } }
    }
    try {
      return { ok: true, result: await handler(params ?? {}) }
    } catch (error) {
      return { ok: false, error: toErrorData(error) }
    }
  }

  /**
   * When the app starts (its first hello), removes the containers an ended app
   * left behind (rule 17), in the background: a hello doesn't wait for the
   * removal. (It does ask Docker whether it answers, for runsAs, but only
   * briefly: dockerInfo's timeout is short.)
   */
  private removeOrphanContainersOnce(): void {
    if (this.orphansRemoved) {
      return
    }
    this.orphansRemoved = true
    void this.registry.removeOrphanContainers().catch(() => {})
  }

  /** Stops every managed instance; external ones keep running. */
  async shutdown(): Promise<void> {
    for (const stop of this.subscriptions.values()) {
      stop()
    }
    this.subscriptions.clear()
    this.inbox.shutdown()
    await this.registry.shutdown()
  }

  private makeHandlers(): Handlers {
    return {
      "engine.hello": async () => {
        this.removeOrphanContainersOnce()
        const runsAs = await this.registry.runsAs()
        return {
          version: this.options.version,
          canManage: runsAs.length > 0,
          runsAs,
          catalogs: this.store.releases(),
          canDownload: this.options.appData !== undefined,
        }
      },
      subscribe: async (topic) => {
        this.subscribe(topic)
        return {}
      },
      unsubscribe: async (topic) => {
        this.subscriptions.get(topic.key)?.()
        this.subscriptions.delete(topic.key)
        return {}
      },
      "instances.list": async () => {
        // Attach any emulators started elsewhere since the last look.
        await this.registry.discover().catch(() => {})
        return Promise.all(this.registry.all().map((instance) => this.status(instance)))
      },
      "instances.start": async ({ port, runsAs }) => {
        const instance = await this.registry.start(port, runsAs)
        // Capture is always on for a managed instance (rule 15).
        this.inbox.start(instance.id, await this.inboxInstance(instance.id))
        return this.status(instance)
      },
      "instances.stop": async ({ instance }) => {
        // Stop first: an external instance is never stopped, and its capture stays on.
        const stopped = await this.registry.stop(instance)
        this.inbox.forget(instance)
        return this.status(stopped)
      },
      "instances.forget": async ({ instance }) => {
        this.registry.forget(instance)
        this.inbox.forget(instance)
        return {}
      },
      "instances.logs": async ({ instance, after }) => {
        const logs = this.logsOf(this.registry.get(instance))
        return { epoch: logs.epoch, lines: logs.since(after) }
      },
      call: async (call) => this.caller.call(call),
      "services.list": async ({ instance }) => this.store.listServices(this.catalogOf(instance)),
      "services.describe": async ({ instance, service }) =>
        this.store.describeService(this.catalogOf(instance), service),
      "shapes.get": async ({ instance, service, ids }) =>
        this.store.shapes(this.catalogOf(instance), service, ids ?? []),
      "resourceTypes.list": async ({ instance }) =>
        this.store.resourceTypes(this.catalogOf(instance)),
      "services.active": async ({ instance, region }) => this.activeServices(instance, region),
      "catalogs.download": async ({ release }) => this.downloadCatalog(release),
      "s3.upload": async (params) => {
        await upload(await this.s3Client(params), params)
        return {}
      },
      "s3.download": async (params) => ({
        size: await download(await this.s3Client(params), params),
      }),
      "s3.read": async (params) => readObject(await this.s3Client(params), params),
      "s3.putText": async (params) => {
        await putText(await this.s3Client(params), params)
        return {}
      },
      "s3.presign": async (params) =>
        presign(await this.registry.get(params.instance).connection(), params),
      "assembly.check": async ({ instance, assembly }) => this.check(instance, assembly),
      "assembly.strip": async ({ assembly, destination }) => stripAssembly(assembly, destination),
      "assembly.deploy": async (params) => this.deploy(params),
      "inbox.list": async ({ instance }) => {
        // Capture an earlier run left on an external instance picks up where it was.
        await this.inbox.resume(instance, await this.inboxInstance(instance))
        return this.inbox.list(instance, this.registry.get(instance).ownership)
      },
      "inbox.capture": async ({ instance, on }) =>
        this.inbox.capture(instance, await this.inboxInstance(instance), on),
      "inbox.clear": async ({ instance }) => {
        this.inbox.clear(instance)
        return {}
      },
    }
  }

  /**
   * What the inbox needs to capture on an instance: calls to it, and its
   * release's model. Capture follows each user pool's region (rule 15), so
   * it looks in every region the app offers, and the run folder's, and sets
   * up only in those the instance has enabled; a global service's calls
   * (IAM's, Account's) go to its home region (rule 16).
   */
  private async inboxInstance(id: string): Promise<InboxInstance> {
    const instance = this.registry.get(id)
    // An instance that doesn't answer yet has its run folder's region read on its next start.
    const connection = await instance.connection().catch(() => undefined)
    const callIn = (region: string): CallInstance => {
      return async (service, operation, input) => {
        const signedFor = regionFor(service, region)
        const call = { instance: id, region: signedFor, service, operation, input }
        const result = await this.caller.call(call)
        return result.output as Record<string, unknown>
      }
    }
    const looked = captureRegions(regions, connection?.region)
    return {
      ownership: instance.ownership,
      regions: looked,
      enabledRegions: () => enabledAmong(looked, callIn(homeRegions.account)),
      callIn,
      updateMembers: async () => {
        const model = await this.store.service(this.catalogOf(id), "cognitoidentityprovider")
        const update = model.operations.find((operation) => operation.name === "UpdateUserPool")
        const input = update?.input ? model.shapes.get(update.input) : undefined
        if (!input?.members) {
          throw new EngineError("unavailable", "this release's Cognito model has no UpdateUserPool")
        }
        return input.members.map((member) => member.name)
      },
    }
  }

  /**
   * Downloads a release's catalog into the app's data folder, verified against
   * the publish-catalog workflow's attestation (rule 13).
   */
  private async downloadCatalog(release: string): Promise<CatalogDownloadResult> {
    const appData = this.options.appData
    if (appData === undefined) {
      throw new EngineError("unavailable", "this engine has no folder to keep catalogs in")
    }
    let download = this.downloads.get(release)
    if (!download) {
      download = downloadCatalog({
        release,
        catalogs: downloadedCatalogs(appData),
        partial: join(appData, "catalog-downloads"),
        releasesUrl: catalogPublisher.releasesUrl,
        verify: async (attestation, manifest) => {
          const trustedRoot = await getTrustedRoot({
            cachePath: join(appData, "sigstore"),
          }).catch((error: unknown) => {
            const reason = error instanceof Error ? error.message : String(error)
            throw new EngineError("unavailable", `couldn't get Sigstore's trusted root: ${reason}`)
          })
          verifyAttestation(attestation, manifest, catalogPublisher.workflow, trustedRoot)
        },
      }).finally(() => this.downloads.delete(release))
      this.downloads.set(release, download)
    }
    await download
    return { catalogs: this.store.releases() }
  }

  /** S3's client for an instance, signing for the region given (rule 16). */
  private s3Client(params: RegionParams) {
    return this.caller.client(this.registry.get(params.instance), params.region, "s3")
  }

  /**
   * The instance's active services in a region, from its CloudTrail event
   * history alone (rule 14): the global services' from their home regions
   * (rule 16).
   */
  private async activeServices(instance: string, region: string): Promise<ActiveServiceList> {
    checkRegion(region)
    const catalog = this.catalogOf(instance)
    const sources = await this.store.sourcesOf(catalog)
    const events = await regionWriteEvents(this.caller, instance, region, sources)
    return { catalog, services: activeServices(events, sources) }
  }

  /** Every stack resource of an assembly, with whether the instance's release creates its type. */
  private async check(instance: string, assembly: string): Promise<AssemblyCheck> {
    const catalog = this.catalogOf(instance)
    const { resourceTypes } = await this.store.resourceTypes(catalog)
    return { catalog, resources: checkAssembly(assembly, coverageLookup(resourceTypes)) }
  }

  /**
   * Deploys an assembly onto a managed instance (rule 8): an external one may
   * hold someone else's state. Updating a stack that exists needs the person's
   * confirmation. The result lists what the release doesn't create, and every
   * custom resource, whatever CloudFormation reported (rule 9).
   */
  private async deploy(params: DeployParams): Promise<DeployResult> {
    const instance = this.registry.get(params.instance)
    if (instance.ownership !== "managed") {
      throw new EngineError(
        "conflict",
        `instance ${instance.id} is external: AWS Emulator UI deploys only onto instances it started`,
      )
    }
    const region = checkRegion(params.region)
    checkStackRegions(params.assembly, region)
    const names = assemblyStacks(params.assembly)
    const existing = await this.existingStacks(params.instance, region, names)
    if (existing.length > 0 && !params.confirmUpdate) {
      throw new EngineError(
        "conflict",
        `this would update stacks that already exist on ${instance.id} in ${region}: ${existing.join(", ")}`,
        "UpdateNeedsConfirmation",
      )
    }
    const { resources } = await this.check(params.instance, params.assembly)
    const identity = await this.caller.call({
      instance: params.instance,
      region,
      service: "sts",
      operation: "GetCallerIdentity",
    })
    const stacks = await runDeployment({
      worker: this.options.deployWorker,
      assembly: params.assembly,
      connection: await instance.connection(),
      region,
      account: (identity.output as { Account: string }).Account,
      onProgress: (progress) =>
        this.notify("deployment.progress", { instance: instance.id, ...progress }),
    })
    return {
      stacks,
      notCreated: resources.filter((resource) => resource.created === false),
      customResources: resources.filter((resource) => resource.custom),
    }
  }

  /** The stacks among names that exist on the instance, in region. */
  private async existingStacks(
    instance: string,
    region: string,
    names: string[],
  ): Promise<string[]> {
    const existing: string[] = []
    for (const name of names) {
      try {
        await this.caller.call({
          instance,
          region,
          service: "cloudformation",
          operation: "DescribeStacks",
          input: { StackName: name },
        })
        existing.push(name)
      } catch (error) {
        // CloudFormation answers a stack that doesn't exist with a ValidationError.
        if (!(error instanceof EngineError && error.code === "ValidationError")) {
          throw error
        }
      }
    }
    return existing
  }

  /** An instance's status, with the release whose catalog it uses. */
  private async status(instance: Instance): Promise<InstanceStatus> {
    const report = await instance.status()
    let catalog = ""
    try {
      catalog = this.store.catalogFor(instance.release)
    } catch {
      // No catalogs at all: the instance still lists, with none.
    }
    return { ...report, catalog }
  }

  /** The release whose catalog the instance uses (rule 4). */
  private catalogOf(id: string): string {
    return this.store.catalogFor(this.registry.get(id).release)
  }

  private logsOf(instance: Instance) {
    if (!instance.logs) {
      throw new EngineError(
        "conflict",
        `instance ${instance.id} is external: AWS Emulator UI doesn't see its output`,
      )
    }
    return instance.logs
  }

  /** Sends each new batch of an instance's log lines to the app, until unsubscribed. */
  private subscribe(topic: Topic): void {
    const instance = this.registry.get(topic.key)
    const logs = this.logsOf(instance)
    this.subscriptions.get(topic.key)?.()
    const stop = logs.listen((lines) =>
      this.notify("instance.log", { instance: instance.id, epoch: logs.epoch, lines }),
    )
    this.subscriptions.set(topic.key, stop)
  }
}
