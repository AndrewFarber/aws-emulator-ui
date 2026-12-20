// ECS: its outputs, as they cross in a call, in the shapes its console works
// with. Plain functions, no React, so `just test-web` tests them under plain Node.

import type { Pair } from "../../components/pairs"
import type { ECS, Jsonified } from "../sdk"

/** The last part of an ARN: a task's ID, a cluster's or service's name. */
export function arnName(arn: string): string {
  return arn.slice(arn.lastIndexOf("/") + 1)
}

/** A task definition revision as people name it: "web:3". */
export function revisionLabel(arn: string): string {
  return arnName(arn)
}

export type Cluster = {
  name: string
  arn: string
  /** ACTIVE, PROVISIONING, DEPROVISIONING, FAILED or INACTIVE. */
  status: string
  services: number
  running: number
  pending: number
}

export function cluster(c: Jsonified<ECS.Cluster>): Cluster {
  return {
    name: c.clusterName ?? "",
    arn: c.clusterArn ?? "",
    status: c.status ?? "",
    services: c.activeServicesCount ?? 0,
    running: c.runningTasksCount ?? 0,
    pending: c.pendingTasksCount ?? 0,
  }
}

export type Service = {
  name: string
  arn: string
  /** ACTIVE, DRAINING or INACTIVE. */
  status: string
  desired: number
  running: number
  pending: number
  /** Its task definition revision, as "web:3". */
  revision: string
  /** The primary deployment's rollout: IN_PROGRESS, COMPLETED or FAILED. */
  rollout?: string
  /** Its newest events first; times as ISO 8601. */
  events: { at?: string; message: string }[]
}

export function service(s: Jsonified<ECS.Service>): Service {
  const primary = s.deployments?.find((d) => d.status === "PRIMARY")
  return {
    name: s.serviceName ?? "",
    arn: s.serviceArn ?? "",
    status: s.status ?? "",
    desired: s.desiredCount ?? 0,
    running: s.runningCount ?? 0,
    pending: s.pendingCount ?? 0,
    revision: revisionLabel(s.taskDefinition ?? ""),
    ...(primary?.rolloutState && { rollout: primary.rolloutState }),
    events: (s.events ?? []).map((e) => ({
      ...(e.createdAt !== undefined && { at: e.createdAt }),
      message: e.message ?? "",
    })),
  }
}

export type TaskContainer = {
  name: string
  image: string
  lastStatus: string
  exitCode?: number
  reason?: string
}

export type Task = {
  id: string
  arn: string
  /** Its task definition revision, as "web:3". */
  revision: string
  /** PROVISIONING, PENDING, RUNNING, STOPPED, … */
  lastStatus: string
  desiredStatus: string
  /** Why it stopped: EssentialContainerExited, UserInitiated, TaskFailedToStart, … */
  stopCode?: string
  stoppedReason?: string
  created?: string
  started?: string
  stopped?: string
  /** Who started it: a service ("ecs-svc/…"), or what RunTask was given. */
  startedBy?: string
  privateIp?: string
  containers: TaskContainer[]
}

export function task(t: Jsonified<ECS.Task>): Task {
  const arn = t.taskArn ?? ""
  const ip = t.containers
    ?.flatMap((c) => c.networkInterfaces ?? [])
    .find((n) => n.privateIpv4Address)?.privateIpv4Address
  return {
    id: arnName(arn),
    arn,
    revision: revisionLabel(t.taskDefinitionArn ?? ""),
    lastStatus: t.lastStatus ?? "",
    desiredStatus: t.desiredStatus ?? "",
    ...(t.stopCode && { stopCode: t.stopCode }),
    ...(t.stoppedReason && { stoppedReason: t.stoppedReason }),
    ...(t.createdAt !== undefined && { created: t.createdAt }),
    ...(t.startedAt !== undefined && { started: t.startedAt }),
    ...(t.stoppedAt !== undefined && { stopped: t.stoppedAt }),
    ...(t.startedBy && { startedBy: t.startedBy }),
    ...(ip && { privateIp: ip }),
    containers: (t.containers ?? []).map((c) => ({
      name: c.name ?? "",
      image: c.image ?? "",
      lastStatus: c.lastStatus ?? "",
      ...(c.exitCode !== undefined && c.exitCode !== null && { exitCode: c.exitCode }),
      ...(c.reason && { reason: c.reason }),
    })),
  }
}

/** Whether a task is on its way somewhere (not stopped, or stopping), so its page polls. */
export function taskChanging(t: Task): boolean {
  return t.lastStatus !== "STOPPED"
}

/** Newest first: by when it was created. */
export function byNewest(a: Task, b: Task): number {
  return (b.created ?? "").localeCompare(a.created ?? "")
}

/** A container's awslogs settings: the group and stream prefix its logs go to. */
export type LogTarget = { group: string; prefix: string }

export type ContainerDefinition = {
  name: string
  image: string
  essential: boolean
  command: string[]
  environment: Pair[]
  ports: number[]
  logs?: LogTarget
}

export type TaskDefinition = {
  arn: string
  family: string
  revision: number
  /** ACTIVE or INACTIVE (deregistered). */
  status: string
  cpu?: string
  memory?: string
  networkMode?: string
  compatibilities: string[]
  executionRoleArn?: string
  taskRoleArn?: string
  containers: ContainerDefinition[]
}

export function taskDefinition(d: Jsonified<ECS.TaskDefinition>): TaskDefinition {
  return {
    arn: d.taskDefinitionArn ?? "",
    family: d.family ?? "",
    revision: d.revision ?? 0,
    status: d.status ?? "",
    ...(d.cpu && { cpu: d.cpu }),
    ...(d.memory && { memory: d.memory }),
    ...(d.networkMode && { networkMode: d.networkMode }),
    compatibilities: d.requiresCompatibilities ?? d.compatibilities ?? [],
    ...(d.executionRoleArn && { executionRoleArn: d.executionRoleArn }),
    ...(d.taskRoleArn && { taskRoleArn: d.taskRoleArn }),
    containers: (d.containerDefinitions ?? []).map((c) => {
      const options = c.logConfiguration?.options ?? {}
      const awslogs = c.logConfiguration?.logDriver === "awslogs" && options["awslogs-group"]
      return {
        name: c.name ?? "",
        image: c.image ?? "",
        essential: c.essential ?? true,
        command: c.command ?? [],
        environment: (c.environment ?? []).map((e) => ({
          key: e.name ?? "",
          value: e.value ?? "",
        })),
        ports: (c.portMappings ?? []).map((p) => p.containerPort ?? 0),
        ...(awslogs && {
          logs: {
            group: options["awslogs-group"] ?? "",
            prefix: options["awslogs-stream-prefix"] ?? "",
          },
        }),
      }
    }),
  }
}

/**
 * The stream an awslogs container writes a task's logs to: prefix/container/task
 * ID, as ECS names it. Without a prefix there's no such stream (ECS uses the
 * container's ID instead).
 */
export function logStream(
  target: LogTarget,
  container: string,
  taskId: string,
): string | undefined {
  return target.prefix ? `${target.prefix}/${container}/${taskId}` : undefined
}

/** The members of DescribeTaskDefinition's output that RegisterTaskDefinition takes back. */
const registerable = [
  "family",
  "taskRoleArn",
  "executionRoleArn",
  "networkMode",
  "containerDefinitions",
  "volumes",
  "placementConstraints",
  "requiresCompatibilities",
  "cpu",
  "memory",
  "pidMode",
  "ipcMode",
  "proxyConfiguration",
  "inferenceAccelerators",
  "ephemeralStorage",
  "runtimePlatform",
  "enableFaultInjection",
] as const

/**
 * A revision as JSON to edit into the next one: only what RegisterTaskDefinition
 * takes (no ARN, revision, status, registeredAt or compatibilities).
 */
export function revisionJson(d: Jsonified<ECS.TaskDefinition>): string {
  const kept = Object.fromEntries(
    registerable
      .filter((key) => d[key] !== undefined && d[key] !== null)
      .map((key) => [key, d[key]]),
  )
  return JSON.stringify(kept, null, 2)
}

/** A revision's JSON read back for RegisterTaskDefinition, or why it can't be. */
export function parseRevision(
  text: string,
): { input: Jsonified<ECS.RegisterTaskDefinitionRequest> } | { problem: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (err) {
    return { problem: `Not JSON: ${err instanceof Error ? err.message : String(err)}` }
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { problem: "A task definition is a JSON object." }
  }
  const d = parsed as Record<string, unknown>
  if (typeof d.family !== "string" || d.family === "") return { problem: "It needs a family." }
  if (!Array.isArray(d.containerDefinitions) || d.containerDefinitions.length === 0) {
    return { problem: "It needs at least one container definition." }
  }
  const unknown = Object.keys(d).filter((k) => !(registerable as readonly string[]).includes(k))
  if (unknown.length > 0)
    return { problem: `RegisterTaskDefinition doesn't take ${unknown.join(", ")}.` }
  return { input: d as Jsonified<ECS.RegisterTaskDefinitionRequest> }
}

/** Whether a stopped task failed: it never started, or a container exited non-zero. */
export function stoppedBadly(t: Task): boolean {
  if (t.stopCode === "TaskFailedToStart") return true
  return t.containers.some((c) => c.exitCode !== undefined && c.exitCode !== 0)
}
