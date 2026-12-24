// ECS: its calls through the engine, with the AWS SDK's own types.

import type { RegionParams } from "@/api/types"
import { sdkCall } from "../client"
import type { ECS, Jsonified } from "../sdk"
import { vpc } from "../vpc/client"
import {
  type Cluster,
  cluster,
  revisionJson,
  type Service,
  service,
  type Task,
  type TaskDefinition,
  task,
  taskDefinition,
} from "./map"

/** One ECS call, its input and output typed by the SDK. */
function ecsCall<Input, Output>(where: RegionParams, operation: string, input: Jsonified<Input>) {
  return sdkCall<Input, Output>(where, "ecs", operation, input)
}

/** Splits a list into chunks: Describe calls take 10 services or 100 tasks at a time. */
function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

/** What Run task takes here. */
export type TaskRun = {
  cluster: string
  /** A revision, as "web:3", or a family for its latest. */
  taskDefinition: string
  count: number
  subnet: string
  publicIp: boolean
  /** Overrides one container's command (Run task gives its first container's), when given. */
  command?: { container: string; args: string[] }
}

/** A subnet to run awsvpc tasks in. */
export type Subnet = { id: string; cidr: string; zone: string }

/** A revision: what the console shows, and its JSON to edit into the next one. */
export type Revision = { definition: TaskDefinition; json: string }

export const ecs = {
  async listClusters(where: RegionParams): Promise<Cluster[]> {
    const arns: string[] = []
    let nextToken: string | undefined
    do {
      const out = await ecsCall<ECS.ListClustersRequest, ECS.ListClustersResponse>(
        where,
        "ListClusters",
        nextToken ? { nextToken } : {},
      )
      arns.push(...(out.clusterArns ?? []))
      nextToken = out.nextToken
    } while (nextToken)
    const clusters: Cluster[] = []
    for (const batch of chunks(arns, 100)) {
      const out = await ecsCall<ECS.DescribeClustersRequest, ECS.DescribeClustersResponse>(
        where,
        "DescribeClusters",
        { clusters: batch },
      )
      clusters.push(...(out.clusters ?? []).map(cluster))
    }
    return clusters.sort((a, b) => a.name.localeCompare(b.name))
  },

  async describeCluster(where: RegionParams, name: string): Promise<Cluster> {
    const out = await ecsCall<ECS.DescribeClustersRequest, ECS.DescribeClustersResponse>(
      where,
      "DescribeClusters",
      { clusters: [name] },
    )
    const found = out.clusters?.[0]
    if (!found || found.status === "INACTIVE") throw new Error(`There's no cluster ${name}.`)
    return cluster(found)
  },

  async createCluster(where: RegionParams, name: string): Promise<void> {
    await ecsCall<ECS.CreateClusterRequest, ECS.CreateClusterResponse>(where, "CreateCluster", {
      clusterName: name,
    })
  },

  async deleteCluster(where: RegionParams, name: string): Promise<void> {
    await ecsCall<ECS.DeleteClusterRequest, ECS.DeleteClusterResponse>(where, "DeleteCluster", {
      cluster: name,
    })
  },

  async services(where: RegionParams, clusterName: string): Promise<Service[]> {
    const arns: string[] = []
    let nextToken: string | undefined
    do {
      const out = await ecsCall<ECS.ListServicesRequest, ECS.ListServicesResponse>(
        where,
        "ListServices",
        { cluster: clusterName, ...(nextToken && { nextToken }) },
      )
      arns.push(...(out.serviceArns ?? []))
      nextToken = out.nextToken
    } while (nextToken)
    const services: Service[] = []
    for (const batch of chunks(arns, 10)) {
      const out = await ecsCall<ECS.DescribeServicesRequest, ECS.DescribeServicesResponse>(
        where,
        "DescribeServices",
        { cluster: clusterName, services: batch },
      )
      services.push(...(out.services ?? []).map(service))
    }
    return services.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** Sets a service's desired count, or starts a new deployment of its revision. */
  async updateService(
    where: RegionParams,
    clusterName: string,
    name: string,
    change: { desired: number } | { forceNewDeployment: true },
  ): Promise<void> {
    await ecsCall<ECS.UpdateServiceRequest, ECS.UpdateServiceResponse>(where, "UpdateService", {
      cluster: clusterName,
      service: name,
      ...("desired" in change ? { desiredCount: change.desired } : { forceNewDeployment: true }),
    })
  },

  /** Deletes a service, stopping its tasks first (force). */
  async deleteService(where: RegionParams, clusterName: string, name: string): Promise<void> {
    await ecsCall<ECS.DeleteServiceRequest, ECS.DeleteServiceResponse>(where, "DeleteService", {
      cluster: clusterName,
      service: name,
      force: true,
    })
  },

  /** A cluster's tasks, running and stopped (ECS keeps stopped ones about an hour). */
  async tasks(where: RegionParams, clusterName: string): Promise<Task[]> {
    const arns: string[] = []
    for (const desiredStatus of ["RUNNING", "STOPPED"] as const) {
      let nextToken: string | undefined
      do {
        const out = await ecsCall<ECS.ListTasksRequest, ECS.ListTasksResponse>(where, "ListTasks", {
          cluster: clusterName,
          desiredStatus,
          ...(nextToken && { nextToken }),
        })
        arns.push(...(out.taskArns ?? []))
        nextToken = out.nextToken
      } while (nextToken)
    }
    return describeTasks(where, clusterName, [...new Set(arns)])
  },

  async describeTask(where: RegionParams, clusterName: string, id: string): Promise<Task> {
    const [found] = await describeTasks(where, clusterName, [id])
    if (!found) throw new Error(`There's no task ${id} in ${clusterName}.`)
    return found
  },

  /** Runs tasks; returns their IDs, or throws with ECS's failures. */
  async runTask(where: RegionParams, run: TaskRun): Promise<string[]> {
    const out = await ecsCall<ECS.RunTaskRequest, ECS.RunTaskResponse>(where, "RunTask", {
      cluster: run.cluster,
      taskDefinition: run.taskDefinition,
      count: run.count,
      launchType: "FARGATE",
      startedBy: "emulator-ui",
      networkConfiguration: {
        awsvpcConfiguration: {
          subnets: [run.subnet],
          assignPublicIp: run.publicIp ? "ENABLED" : "DISABLED",
        },
      },
      ...(run.command && {
        overrides: {
          containerOverrides: [{ name: run.command.container, command: run.command.args }],
        },
      }),
    })
    const failures = (out.failures ?? []).map(
      (f) => `${f.reason ?? "failed"}${f.detail ? `: ${f.detail}` : ""}`,
    )
    if ((out.tasks ?? []).length === 0 && failures.length > 0) throw new Error(failures.join("; "))
    return (out.tasks ?? []).map((t) => task(t).id)
  },

  async stopTask(where: RegionParams, clusterName: string, id: string): Promise<void> {
    await ecsCall<ECS.StopTaskRequest, ECS.StopTaskResponse>(where, "StopTask", {
      cluster: clusterName,
      task: id,
      reason: "Stopped from AWS Emulator UI",
    })
  },

  async families(where: RegionParams): Promise<string[]> {
    const families: string[] = []
    let nextToken: string | undefined
    do {
      const out = await ecsCall<
        ECS.ListTaskDefinitionFamiliesRequest,
        ECS.ListTaskDefinitionFamiliesResponse
      >(where, "ListTaskDefinitionFamilies", { status: "ALL", ...(nextToken && { nextToken }) })
      families.push(...(out.families ?? []))
      nextToken = out.nextToken
    } while (nextToken)
    return families.sort((a, b) => a.localeCompare(b))
  },

  /** A family's revisions, newest first, active and deregistered. */
  async revisions(where: RegionParams, family: string): Promise<string[]> {
    const arns: string[] = []
    for (const status of ["ACTIVE", "INACTIVE"] as const) {
      let nextToken: string | undefined
      do {
        const out = await ecsCall<ECS.ListTaskDefinitionsRequest, ECS.ListTaskDefinitionsResponse>(
          where,
          "ListTaskDefinitions",
          { familyPrefix: family, status, sort: "DESC", ...(nextToken && { nextToken }) },
        )
        arns.push(...(out.taskDefinitionArns ?? []))
        nextToken = out.nextToken
      } while (nextToken)
    }
    // familyPrefix matches by prefix: keep this family's own.
    const own = arns.filter((arn) => arn.slice(arn.lastIndexOf("/") + 1).startsWith(`${family}:`))
    const revision = (arn: string) => Number(arn.slice(arn.lastIndexOf(":") + 1))
    return own.sort((a, b) => revision(b) - revision(a))
  },

  async revision(where: RegionParams, arn: string): Promise<Revision> {
    const out = await ecsCall<
      ECS.DescribeTaskDefinitionRequest,
      ECS.DescribeTaskDefinitionResponse
    >(where, "DescribeTaskDefinition", { taskDefinition: arn })
    const d = out.taskDefinition ?? {}
    return { definition: taskDefinition(d), json: revisionJson(d) }
  },

  /** Registers the next revision; returns its ARN. */
  async register(
    where: RegionParams,
    input: Jsonified<ECS.RegisterTaskDefinitionRequest>,
  ): Promise<string> {
    const out = await ecsCall<
      ECS.RegisterTaskDefinitionRequest,
      ECS.RegisterTaskDefinitionResponse
    >(where, "RegisterTaskDefinition", input)
    return out.taskDefinition?.taskDefinitionArn ?? ""
  },

  async deregister(where: RegionParams, arn: string): Promise<void> {
    await ecsCall<ECS.DeregisterTaskDefinitionRequest, ECS.DeregisterTaskDefinitionResponse>(
      where,
      "DeregisterTaskDefinition",
      { taskDefinition: arn },
    )
  },

  /** The instance's subnets, for running awsvpc tasks. */
  async subnets(where: RegionParams): Promise<Subnet[]> {
    const subnets = await vpc.listSubnets(where)
    return subnets.map((s) => ({ id: s.id, cidr: s.cidr, zone: s.availabilityZone }))
  },
}

async function describeTasks(
  where: RegionParams,
  clusterName: string,
  ids: string[],
): Promise<Task[]> {
  const tasks: Task[] = []
  for (const batch of chunks(ids, 100)) {
    const out = await ecsCall<ECS.DescribeTasksRequest, ECS.DescribeTasksResponse>(
      where,
      "DescribeTasks",
      { cluster: clusterName, tasks: batch },
    )
    tasks.push(...(out.tasks ?? []).map(task))
  }
  return tasks
}
