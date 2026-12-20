// The engine: every method the app calls, over the registry, the catalogs and
// the caller. The desktop app's main process holds one and calls request();
// nothing else reaches it.

import { Caller } from "./calls/caller.ts"
import { presign } from "./calls/presign.ts"
import { download, putText, readObject, upload } from "./calls/transfers.ts"
import { CatalogStore } from "./catalog/store.ts"
import { checkAssembly, coverageLookup } from "./cdk/check.ts"
import { assemblyStacks, runDeployment } from "./cdk/deploy.ts"
import { stripAssembly } from "./cdk/strip.ts"
import { EngineError, toErrorData } from "./errors.ts"
import type { WatchdogCommand } from "./instances/process.ts"
import { type Instance, Registry } from "./instances/registry.ts"
import {
  type AssemblyCheck,
  type DeployParams,
  type DeployResult,
  type Envelope,
  type InstanceStatus,
  type MethodName,
  type Methods,
  methodInfos,
  type Notifications,
  type Topic,
} from "./protocol.ts"

export interface EngineOptions {
  /** Slipwork's version, for engine.hello. */
  version: string
  /** The folder of shipped catalogs, one per release. */
  catalogs: string
  watchdog: WatchdogCommand
  /** How to run the deploy worker (src/cdk/deploy-worker.ts, or its bundle). */
  deployWorker: WatchdogCommand
  /** The aws-emulator binary; found on PATH when not given. */
  bin?: string
  /** The home folder whose ~/.aws/emulator holds the run folders. */
  home?: string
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
  private readonly handlers: Handlers

  constructor(options: EngineOptions, notify: Notify) {
    this.options = options
    this.notify = notify
    this.registry = new Registry({
      watchdog: options.watchdog,
      bin: options.bin,
      home: options.home,
    })
    this.store = new CatalogStore(options.catalogs)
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

  /** Stops every managed instance; external ones keep running. */
  async shutdown(): Promise<void> {
    for (const stop of this.subscriptions.values()) {
      stop()
    }
    this.subscriptions.clear()
    await this.registry.shutdown()
  }

  private makeHandlers(): Handlers {
    return {
      "engine.hello": async () => ({
        version: this.options.version,
        canManage: this.registry.canManage(),
        catalogs: this.store.releases(),
        methods: methodInfos(),
      }),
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
      "instances.start": async ({ port }) => this.status(await this.registry.start(port)),
      "instances.attach": async ({ port }) => this.status(this.registry.attach(port)),
      "instances.stop": async ({ instance }) => this.status(await this.registry.stop(instance)),
      "instances.forget": async ({ instance }) => {
        this.registry.forget(instance)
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
      "s3.upload": async (params) => {
        await upload(await this.caller.client(this.registry.get(params.instance), "s3"), params)
        return {}
      },
      "s3.download": async (params) => ({
        size: await download(
          await this.caller.client(this.registry.get(params.instance), "s3"),
          params,
        ),
      }),
      "s3.read": async (params) =>
        readObject(await this.caller.client(this.registry.get(params.instance), "s3"), params),
      "s3.putText": async (params) => {
        await putText(await this.caller.client(this.registry.get(params.instance), "s3"), params)
        return {}
      },
      "s3.presign": async (params) =>
        presign(await this.registry.get(params.instance).connection(), params),
      "assembly.check": async ({ instance, assembly }) => this.check(instance, assembly),
      "assembly.strip": async ({ assembly, destination, keep }) =>
        stripAssembly(assembly, destination, keep ?? []),
      "assembly.deploy": async (params) => this.deploy(params),
    }
  }

  /** Every resource of an assembly, with whether the instance's release creates its type. */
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
        `instance ${instance.id} is external: slipwork deploys only onto instances it started`,
      )
    }
    const existing = await this.existingStacks(params.instance, assemblyStacks(params.assembly))
    if (existing.length > 0 && !params.confirmUpdate) {
      throw new EngineError(
        "conflict",
        `this would update stacks that already exist on ${instance.id}: ${existing.join(", ")}`,
        "UpdateNeedsConfirmation",
      )
    }
    const { resources } = await this.check(params.instance, params.assembly)
    const identity = await this.caller.call({
      instance: params.instance,
      service: "sts",
      operation: "GetCallerIdentity",
    })
    const stacks = await runDeployment({
      worker: this.options.deployWorker,
      assembly: params.assembly,
      connection: await instance.connection(),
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

  /** The stacks among names that exist on the instance. */
  private async existingStacks(instance: string, names: string[]): Promise<string[]> {
    const existing: string[] = []
    for (const name of names) {
      try {
        await this.caller.call({
          instance,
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
        "invalid",
        `instance ${instance.id} is external: slipwork doesn't see its output`,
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
