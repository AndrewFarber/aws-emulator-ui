// ECS's outputs in the shapes its console works with, and revisions' JSON.

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  logStream,
  parseRevision,
  revisionJson,
  service,
  stoppedBadly,
  task,
  taskDefinition,
} from "../src/api/ecs/map.ts"
import { clusterSearch } from "../src/features/ecs/cluster-tabs.ts"
import { commandArgs, definitionsSearch, starterTaskDefinition } from "../src/features/ecs/run.ts"

const taskArn = "arn:aws:ecs:us-east-1:000000000000:task/shop/3f2a9c1e4b5d6e7f8a9b0c1d2e3f4a5b"

test("a stopped task reads its stop code, reason, revision and each container's exit", () => {
  const t = task({
    taskArn,
    taskDefinitionArn: "arn:aws:ecs:us-east-1:000000000000:task-definition/web:3",
    lastStatus: "STOPPED",
    desiredStatus: "STOPPED",
    stopCode: "TaskFailedToStart",
    stoppedReason: "CannotPullContainerError: failed to resolve ref",
    createdAt: "2026-12-19T18:05:07.001Z",
    containers: [
      {
        name: "app",
        image: "example.invalid/nope:1",
        lastStatus: "STOPPED",
        reason: "CannotPullContainerError",
        networkInterfaces: [{ privateIpv4Address: "172.31.0.4" }],
      },
    ],
  })
  assert.equal(t.id, "3f2a9c1e4b5d6e7f8a9b0c1d2e3f4a5b")
  assert.equal(t.revision, "web:3")
  assert.equal(t.stopCode, "TaskFailedToStart")
  assert.equal(t.privateIp, "172.31.0.4")
  assert.deepEqual(t.containers, [
    {
      name: "app",
      image: "example.invalid/nope:1",
      lastStatus: "STOPPED",
      reason: "CannotPullContainerError",
    },
  ])
  assert.equal(
    task({ taskArn, containers: [{ name: "app", exitCode: 0 }] }).containers[0].exitCode,
    0,
  )
})

test("a service reads its counts, revision and primary deployment's rollout", () => {
  const s = service({
    serviceName: "web",
    desiredCount: 2,
    runningCount: 0,
    pendingCount: 2,
    taskDefinition: "arn:aws:ecs:us-east-1:000000000000:task-definition/web:2",
    deployments: [
      { status: "ACTIVE", rolloutState: "COMPLETED" },
      { status: "PRIMARY", rolloutState: "IN_PROGRESS" },
    ],
    events: [{ createdAt: "2026-12-19T18:00:00Z", message: "has reached a steady state." }],
  })
  assert.equal(s.revision, "web:2")
  assert.equal(s.rollout, "IN_PROGRESS")
  assert.deepEqual(s.events, [
    { at: "2026-12-19T18:00:00Z", message: "has reached a steady state." },
  ])
})

test("an awslogs container writes a task's logs to prefix/container/task ID", () => {
  const d = taskDefinition({
    family: "web",
    revision: 3,
    containerDefinitions: [
      {
        name: "app",
        image: "node:24-alpine",
        environment: [{ name: "GREETING", value: "hi" }],
        portMappings: [{ containerPort: 8080 }],
        logConfiguration: {
          logDriver: "awslogs",
          options: { "awslogs-group": "/ecs/web", "awslogs-stream-prefix": "app" },
        },
      },
    ],
  })
  const [container] = d.containers
  assert.deepEqual(container.logs, { group: "/ecs/web", prefix: "app" })
  assert.deepEqual(container.environment, [{ key: "GREETING", value: "hi" }])
  assert.deepEqual(container.ports, [8080])
  assert.equal(logStream({ group: "/ecs/web", prefix: "app" }, "app", "3f2a"), "app/app/3f2a")
  assert.equal(logStream({ group: "/ecs/web", prefix: "" }, "app", "3f2a"), undefined)
})

test("a revision's JSON keeps only what RegisterTaskDefinition takes, and reads back", () => {
  const json = revisionJson({
    taskDefinitionArn: "arn:aws:ecs:us-east-1:000000000000:task-definition/web:3",
    family: "web",
    revision: 3,
    status: "ACTIVE",
    compatibilities: ["EC2", "FARGATE"],
    requiresCompatibilities: ["FARGATE"],
    cpu: "256",
    containerDefinitions: [{ name: "app", image: "node:24-alpine" }],
  })
  assert.deepEqual(Object.keys(JSON.parse(json)).sort(), [
    "containerDefinitions",
    "cpu",
    "family",
    "requiresCompatibilities",
  ])
  assert.ok("input" in parseRevision(json))
  assert.deepEqual(
    parseRevision('{"family": "web", "containerDefinitions": [{}], "revision": 4}'),
    {
      problem: "RegisterTaskDefinition doesn't take revision.",
    },
  )
  assert.deepEqual(parseRevision('{"containerDefinitions": [{}]}'), {
    problem: "It needs a family.",
  })
  assert.match((parseRevision("{") as { problem: string }).problem, /^Not JSON/)
})

test("a cluster page's tab is kept in its search, Services left out", () => {
  assert.deepEqual(clusterSearch({ tab: "tasks" }), { tab: "tasks" })
  assert.deepEqual(clusterSearch({ tab: "services" }), {})
  assert.deepEqual(clusterSearch({ tab: "nope" }), {})
})

test("a command typed one argument a line keeps each line whole", () => {
  assert.deepEqual(commandArgs("node\n-e\nconsole.log('a b')\n\n"), [
    "node",
    "-e",
    "console.log('a b')",
  ])
  assert.deepEqual(commandArgs(""), [])
})

test("the starter task definition is what RegisterTaskDefinition takes", () => {
  assert.ok("input" in parseRevision(starterTaskDefinition))
  assert.deepEqual(definitionsSearch({ family: "web", revision: "web:3" }), {
    family: "web",
    revision: "web:3",
  })
  assert.deepEqual(definitionsSearch({ revision: "web:3" }), {})
})

test("a task stopped badly when it never started or a container exited non-zero", () => {
  type StopCode = "EssentialContainerExited" | "TaskFailedToStart" | "UserInitiated"
  const stopped = (stopCode: StopCode, exitCode?: number) =>
    task({
      taskArn,
      stopCode,
      containers: [{ name: "app", ...(exitCode !== undefined && { exitCode }) }],
    })
  assert.equal(stoppedBadly(stopped("EssentialContainerExited", 0)), false)
  assert.equal(stoppedBadly(stopped("EssentialContainerExited", 3)), true)
  assert.equal(stoppedBadly(stopped("TaskFailedToStart")), true)
  assert.equal(stoppedBadly(stopped("UserInitiated", 137)), true)
})
