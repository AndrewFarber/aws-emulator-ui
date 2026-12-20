# ECS console (`ecs`)

Status: done (iteration 1)
Release: 1.0.1296 · Category: Containers · Custom console: Clusters (`/ecs/clusters`), a
cluster's page (`/ecs/clusters/$cluster`: Services, Tasks), a task's page
(`/ecs/clusters/$cluster/tasks/$task`) and Task definitions (`/ecs/task-definitions`)

## Research

### Model

88 operations, 87 implemented (JSON 1.1, API 2014-11-13); DescribeGatewayRoute isn't, and no
page needs it. The model binds model resources for clusters, services, tasks, task definitions,
container instances, capacity providers, and the newer daemons, gateways and service revisions.

The nouns that matter for a console:

- Cluster: `CreateCluster`, `DescribeClusters` (with `STATISTICS`, `SETTINGS`, `TAGS`),
  `ListClusters`, `DeleteCluster`
- TaskDefinition: `RegisterTaskDefinition` (a new revision each time), `DescribeTaskDefinition`,
  `ListTaskDefinitions`, `ListTaskDefinitionFamilies`, `DeregisterTaskDefinition`,
  `DeleteTaskDefinitions`
- Task: `RunTask` (launch type, count, `awsvpc` network configuration, overrides),
  `DescribeTasks`, `ListTasks` (by desired status, family, service), `StopTask` (with a reason)
- Service: `CreateService`, `DescribeServices` (deployments, events), `ListServices`,
  `UpdateService` (desired count, revision, force new deployment), `DeleteService`;
  `ListServiceDeployments`, `DescribeServiceRevisions`
- Rare here: container instances and their agent, capacity providers, attributes, ExecuteCommand
  (needs the Session Manager plugin), task sets, daemons, gateways

Resource types: `AWS::ECS::Cluster`, `TaskDefinition`, `Service`, `CapacityProvider`,
`ClusterCapacityProviderAssociations`, `TaskSet`, `PrimaryTaskSet`, all created.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-19):
GitHub code search counts (`"<Op>Command" ecs language:TypeScript`), AWS's code library, and
what the CDK's constructs create.

| Operation | Hits | Operation | Hits |
| --- | --- | --- | --- |
| DescribeServices | 812 | ListClusters | 285 |
| RunTask | 698 | ListServices | 262 |
| DescribeTasks | 657 | DescribeClusters | 222 |
| ListTasks | 503 | CreateService | 180 |
| UpdateService | 394 | DeleteService | 152 |
| RegisterTaskDefinition | 361 | ListTaskDefinitions | 139 |
| DescribeTaskDefinition | 359 | DeregisterTaskDefinition | 131 |
| StopTask | 310 | CreateCluster | 130 |
| DescribeContainerInstances | 71 | ExecuteCommand | 52 |
| ListServiceDeployments | 37 | | |

- **AWS's code library** ([ECS](https://docs.aws.amazon.com/code-library/latest/ug/ecs_code_examples.html)):
  cluster, service, task definition and task basics, and Fargate and EC2 getting-started
  scenarios. No JavaScript v3 ECS examples exist in `aws-doc-sdk-examples`.
- **The CDK** ([aws_ecs](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_ecs-readme.html),
  [aws_ecs_patterns](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_ecs_patterns-readme.html)):
  `Cluster` (a 2-AZ VPC if none is given, which carries `Custom::VpcRestrictDefaultSG` under the
  default feature flag); `FargateTaskDefinition` with a task role, and an execution role when
  an ECR image, awslogs or secrets need it; containers with port mappings, environment, secrets
  and `LogDriver.awsLogs` (a log group of its own); `FargateService` with desired count, circuit
  breaker, `enableExecuteCommand`; `ApplicationLoadBalancedFargateService` with an ALB, a
  listener, a target group, and outputs `LoadBalancerDNS` and `ServiceURL`.

Tiers:

- **Core:** DescribeServices, ListServices, RunTask, DescribeTasks, ListTasks, StopTask,
  UpdateService, ListTaskDefinitions, DescribeTaskDefinition, ListClusters, DescribeClusters
- **Common:** RegisterTaskDefinition (new revision), DeregisterTaskDefinition, CreateCluster,
  DeleteCluster, DeleteService, a task's logs (CloudWatch Logs)
- **Rare or production-only:** container instances, capacity providers, ExecuteCommand, task
  sets, service revisions, daemons, gateways

### Use cases

Most frequent first, for a person running the emulator locally:

1. See what a stack's cluster holds: its services (desired, running, pending) and tasks.
2. Run a task from a task definition, and see whether it started, why it stopped, and its logs.
3. Find out why a task stopped: stop code, reason, each container's exit code and reason.
4. Scale a service (0, 1, n) or force a new deployment after pushing an image.
5. Read a task definition: its containers, images, environment, ports, log configuration; its
   revisions.
6. Stop a task; clean up a cluster.

### How AWS presents it

Research agent, 2026-12-19 (several developer-guide pages came back empty; unverified parts
noted there):

- **A cluster:** Services, Tasks, Infrastructure, Metrics, Scheduled tasks, Tags. Stopped tasks
  show only with "Filter desired status: Stopped", and only for an hour; the stopped reason sits
  behind a pop-up
  ([stopped task errors](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/stopped-task-errors.html)).
- **A service:** Health and metrics, Deployments (ongoing, last, history; compare two
  revisions), Tasks, Logs, Events, Configuration and networking
  ([deployments](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/view-service-deployment.html)).
  Update service: force new deployment, revision, desired tasks, then many deployment options
  ([update](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/update-service-console-v2.html)).
- **Run task:** cluster, compute, task definition and revision, desired tasks, networking
  (VPC, subnets, security group, public IP), overrides per container (command, environment)
  ([run](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/standalone-task-create.html)).
- **A task:** Configuration, Logs, Networking, Tags; containers with status, exit code and reason.
- **Task definitions:** families, revisions, JSON, Create new revision.

### How others present it

- **Docker Desktop** ([docs](https://docs.docker.com/desktop/use-desktop/container/)): running or
  stopped filter; start, stop, restart, delete; Logs, Inspect, Stats, Exec. Worth taking: logs
  beside the container.
- **Copilot `svc logs`**: `--previous` shows the last stopped task's logs. Worth taking.
- **Cloud Run**, **Azure Container Apps**: revisions with clear states, log stream with follow.
- **k9s**, **Lens**: logs docked under the list, one-click scale.
- Worth taking overall: stopped tasks shown by default with their stop code and reason on the
  row; a task's logs on its page; one-click desired count and force new deployment; a short
  Run task form.

### Probe

Run 2026-12-19 on 1.0.1296 (the scripts below), with `node:24-alpine` already pulled. Results:

- **Clusters, task definitions and services** are created, described, listed and deleted as AWS
  does: revisions count up, `DescribeClusters` gives statistics, a deregistered revision is
  INACTIVE and still listed with `--status INACTIVE`, DeleteService drains, DeleteCluster
  makes it INACTIVE.
- **Validation as AWS:** a Fargate task definition with `awslogs` and no execution role is
  refused ("Fargate requires task definition to have execution role ARN to support log driver
  awslogs"); `awsvpc` without a network configuration is refused.
- **Tasks run real containers, through Docker, only with a public IP:** with
  `assignPublicIp=ENABLED` a task goes PROVISIONING, RUNNING, the container's output reaches
  its awslogs stream (`<prefix>/<container>/<task ID>`), and an image that can't be pulled
  fails it with `TaskFailedToStart` and `CannotPullContainerError`. **Without a public IP a
  task stays PENDING forever.**
- **A task's container stops after about 3.5 seconds** with exit code 0 and
  `EssentialContainerExited`, whatever its command (a loop with `setInterval` included).
- **StopTask** gives `UserInitiated` with the reason given.
- **Services never start their tasks:** desired 2 stays pending 2, running 0, the deployment
  IN_PROGRESS, no events, for at least 90 seconds (services take no public IP). UpdateService
  with a new revision and force new deployment records service deployments; scaling to 0 sets
  the counts.
- ExecuteCommand needs the Session Manager plugin, which the dev shell doesn't have.

The probe scripts, to run again on a new release (they need `jq` and Docker with
`node:24-alpine`):

```sh
#!/usr/bin/env bash
# Probes ECS on a throwaway emulator: the core and common operations in a
# realistic order. Uses node:24-alpine, which must be pulled already. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-ecs.sh
set -uo pipefail
ecs() { aws ecs "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
# Polls a task until its lastStatus is the one asked, at most 60 s.
wait_task() {
  local s=""
  for _ in $(seq 1 60); do
    s="$(aws ecs describe-tasks --cluster probe --tasks "$1" --query 'tasks[0].lastStatus' --output text 2>&1)"
    [ "$s" = "$2" ] && { echo "task: $s"; return 0; }
    sleep 1
  done
  echo "task stayed $s, never $2"
}

step "CreateCluster, DescribeClusters with statistics"
ecs create-cluster --cluster-name probe --settings name=containerInsights,value=enabled | jq -c '.cluster | {clusterName, status, settings}'
ecs describe-clusters --clusters probe --include STATISTICS SETTINGS TAGS | jq -c '.clusters[0] | {status, runningTasksCount, pendingTasksCount, activeServicesCount, registeredContainerInstancesCount, statistics}'
ecs list-clusters | jq -c .

step "Roles and a log group, as the CDK makes them"
aws iam create-role --role-name probe-exec --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"ecs-tasks.amazonaws.com"},"Action":"sts:AssumeRole"}]}' >/dev/null
aws iam attach-role-policy --role-name probe-exec --policy-arn arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy 2>&1 | head -1
aws logs create-log-group --log-group-name /ecs/probe

step "RegisterTaskDefinition: Fargate, awsvpc, awslogs, environment, a port"
td='[{"name":"app","image":"node:24-alpine","essential":true,"command":["node","-e","console.log(\"hello from ecs\", process.env.GREETING); setTimeout(() => {}, 20000)"],"environment":[{"name":"GREETING","value":"hi"}],"portMappings":[{"containerPort":8080}],"logConfiguration":{"logDriver":"awslogs","options":{"awslogs-group":"/ecs/probe","awslogs-region":"us-east-1","awslogs-stream-prefix":"app"}}}]'
ecs register-task-definition --family probe-app --requires-compatibilities FARGATE --network-mode awsvpc --cpu 256 --memory 512 \
  --execution-role-arn arn:aws:iam::000000000000:role/probe-exec --container-definitions "$td" | jq -c '.taskDefinition | {taskDefinitionArn, revision, status}'
ecs register-task-definition --family probe-app --requires-compatibilities FARGATE --network-mode awsvpc --cpu 256 --memory 1024 \
  --execution-role-arn arn:aws:iam::000000000000:role/probe-exec --container-definitions "$td" | jq -c '.taskDefinition.revision'
ecs list-task-definitions | jq -c .
ecs list-task-definition-families | jq -c .
ecs describe-task-definition --task-definition probe-app | jq -c '.taskDefinition | {revision, cpu, memory}'

step "A subnet for awsvpc"
vpc="$(aws ec2 describe-vpcs --query 'Vpcs[0].VpcId' --output text)"
subnet="$(aws ec2 describe-subnets --query 'Subnets[0].SubnetId' --output text)"
echo "vpc $vpc subnet $subnet"

step "RunTask: PROVISIONING -> PENDING -> RUNNING? Does a container really start?"
run="$(aws ecs run-task --cluster probe --task-definition probe-app:1 --launch-type FARGATE \
  --network-configuration "awsvpcConfiguration={subnets=[$subnet],assignPublicIp=ENABLED}" --started-by probe --output json 2>&1)"
echo "$run" | jq -c '{failures, task: (.tasks[0] | {lastStatus, desiredStatus, taskArn})}' 2>/dev/null || echo "$run" | head -5
task="$(echo "$run" | jq -r '.tasks[0].taskArn')"
wait_task "$task" RUNNING
ecs describe-tasks --cluster probe --tasks "$task" | jq -c '.tasks[0] | {lastStatus, healthStatus, startedAt, containers: [.containers[] | {name, lastStatus, runtimeId, networkBindings, networkInterfaces}], attachments: [.attachments[]? | {type, status, details: [.details[]? | .name]}]}'
docker ps --format '{{.Names}} {{.Image}} {{.Status}}' 2>/dev/null | head -5
sleep 3
step "Logs from the awslogs driver in CloudWatch Logs"
aws logs describe-log-streams --log-group-name /ecs/probe --output json | jq -c '[.logStreams[].logStreamName]'
s="$(aws logs describe-log-streams --log-group-name /ecs/probe --query 'logStreams[0].logStreamName' --output text)"
aws logs get-log-events --log-group-name /ecs/probe --log-stream-name "$s" --output json 2>&1 | jq -c '[.events[]?.message]'
step "ListTasks: running, by family, by startedBy"
ecs list-tasks --cluster probe | jq -c .
ecs list-tasks --cluster probe --family probe-app --desired-status RUNNING | jq -c '.taskArns | length'
step "StopTask with a reason; then STOPPED with stoppedReason and exit code"
ecs stop-task --cluster probe --task "$task" --reason "stopped by the probe" | jq -c '.task | {lastStatus, desiredStatus}'
wait_task "$task" STOPPED
ecs describe-tasks --cluster probe --tasks "$task" | jq -c '.tasks[0] | {stopCode, stoppedReason, stoppingAt, stoppedAt, containers: [.containers[] | {exitCode, reason}]}'
step "A task that exits by itself (exit 3) and one with a missing image"
bad='[{"name":"app","image":"node:24-alpine","essential":true,"command":["node","-e","console.error(\"boom\"); process.exit(3)"],"logConfiguration":{"logDriver":"awslogs","options":{"awslogs-group":"/ecs/probe","awslogs-region":"us-east-1","awslogs-stream-prefix":"bad"}}}]'
ecs register-task-definition --family probe-bad --requires-compatibilities FARGATE --network-mode awsvpc --cpu 256 --memory 512 --container-definitions "$bad" >/dev/null
t2="$(aws ecs run-task --cluster probe --task-definition probe-bad --launch-type FARGATE --network-configuration "awsvpcConfiguration={subnets=[$subnet]}" --query 'tasks[0].taskArn' --output text)"
wait_task "$t2" STOPPED
ecs describe-tasks --cluster probe --tasks "$t2" | jq -c '.tasks[0] | {stopCode, stoppedReason, containers: [.containers[] | {exitCode, reason}]}'
missing='[{"name":"app","image":"example.invalid/nope:1","essential":true}]'
ecs register-task-definition --family probe-missing --requires-compatibilities FARGATE --network-mode awsvpc --cpu 256 --memory 512 --container-definitions "$missing" >/dev/null
t3="$(aws ecs run-task --cluster probe --task-definition probe-missing --launch-type FARGATE --network-configuration "awsvpcConfiguration={subnets=[$subnet]}" --query 'tasks[0].taskArn' --output text)"
wait_task "$t3" STOPPED
ecs describe-tasks --cluster probe --tasks "$t3" | jq -c '.tasks[0] | {stopCode, stoppedReason, containers: [.containers[] | {exitCode, reason}]}'
ecs list-tasks --cluster probe --desired-status STOPPED | jq -c '.taskArns | length'

step "CreateService desiredCount 2; running count; events; deployments"
ecs create-service --cluster probe --service-name web --task-definition probe-app:1 --desired-count 2 --launch-type FARGATE \
  --network-configuration "awsvpcConfiguration={subnets=[$subnet]}" | jq -c '.service | {status, desiredCount, runningCount, pendingCount}'
sleep 15
ecs describe-services --cluster probe --services web | jq -c '.services[0] | {status, desiredCount, runningCount, pendingCount, deployments: [.deployments[] | {status, rolloutState, taskDefinition, runningCount}], events: [.events[0:3][] | .message]}'
step "UpdateService: new revision, force new deployment, then scale to 0"
ecs update-service --cluster probe --service web --task-definition probe-app:2 --force-new-deployment | jq -c '.service.deployments | length'
sleep 15
ecs describe-services --cluster probe --services web | jq -c '.services[0] | {runningCount, deployments: [.deployments[] | {status, rolloutState, taskDefinition, runningCount}]}'
ecs list-service-deployments --cluster probe --service web | jq -c '[.serviceDeployments[]? | {status, targetServiceRevisionArn}]' 2>&1 | head -3
ecs update-service --cluster probe --service web --desired-count 0 | jq -c '.service.desiredCount'
sleep 10
ecs describe-services --cluster probe --services web | jq -c '.services[0] | {runningCount, desiredCount}'
ecs list-services --cluster probe | jq -c .
step "ExecuteCommand (needs SSM; AWS refuses unless enableExecuteCommand)"
ecs execute-command --cluster probe --task "$task" --container app --interactive --command "ls" 2>&1 | head -3
step "Tags, container instances, capacity providers"
ecs list-tags-for-resource --resource-arn "$(aws ecs describe-clusters --clusters probe --query 'clusters[0].clusterArn' --output text)" | jq -c .
ecs list-container-instances --cluster probe | jq -c .
step "DeleteService (needs 0 or --force), DeregisterTaskDefinition, DeleteCluster"
ecs delete-service --cluster probe --service web --force | jq -c '.service.status'
ecs deregister-task-definition --task-definition probe-app:1 | jq -c '.taskDefinition.status'
ecs list-task-definitions --status INACTIVE | jq -c .
ecs delete-cluster --cluster probe | jq -c '.cluster.status' | head -2
docker ps -a --format '{{.Names}} {{.Image}} {{.Status}}' 2>/dev/null | head -5
```

Long-running and failing tasks, StopTask's reason, a service watched for 90 s:

```sh
#!/usr/bin/env bash
# ECS follow-up: a long-running task seen mid-run, a task exiting 3, StopTask's
# reason, and whether a service ever starts its tasks. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-ecs-2.sh
set -uo pipefail
aws ecs create-cluster --cluster-name probe >/dev/null
aws logs create-log-group --log-group-name /ecs/probe
aws iam create-role --role-name probe-exec --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"ecs-tasks.amazonaws.com"},"Action":"sts:AssumeRole"}]}' >/dev/null
aws iam attach-role-policy --role-name probe-exec --policy-arn arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy
subnet="$(aws ec2 describe-subnets --query 'Subnets[0].SubnetId' --output text)"
net="awsvpcConfiguration={subnets=[$subnet]}"
reg() {
  local defs
  defs="$(jq -nc --arg family "$1" --arg code "$2" '[{name: "app", image: "node:24-alpine", essential: true, command: ["node", "-e", $code], logConfiguration: {logDriver: "awslogs", options: {"awslogs-group": "/ecs/probe", "awslogs-region": "us-east-1", "awslogs-stream-prefix": $family}}}]')"
  aws ecs register-task-definition --family "$1" --requires-compatibilities FARGATE --network-mode awsvpc --cpu 256 --memory 512 \
    --execution-role-arn arn:aws:iam::000000000000:role/probe-exec \
    --container-definitions "$defs" --output json 2>&1 | jq -c '.taskDefinition.taskDefinitionArn // .' 2>&1 | head -3
}
reg long "console.log('up'); setInterval(() => console.log('tick'), 2000)"
reg bad "console.error('boom'); process.exit(3)"
echo "== a long task, every 3 s for 15 s"
t="$(aws ecs run-task --cluster probe --task-definition long --launch-type FARGATE --network-configuration "$net" --query 'tasks[0].taskArn' --output text)"
for i in 1 2 3 4 5; do
  sleep 3
  aws ecs describe-tasks --cluster probe --tasks "$t" --output json | jq -c '.tasks[0] | {task: .lastStatus, container: .containers[0].lastStatus, exit: .containers[0].exitCode}'
done
aws ecs list-tasks --cluster probe --output json | jq -c '.taskArns | length'
s="$(aws logs describe-log-streams --log-group-name /ecs/probe --log-stream-name-prefix long --query 'logStreams[0].logStreamName' --output text)"
aws logs get-log-events --log-group-name /ecs/probe --log-stream-name "$s" --output json | jq -c '[.events[].message]'
echo "== StopTask with a reason"
aws ecs stop-task --cluster probe --task "$t" --reason "stopped by the probe" >/dev/null
sleep 3
aws ecs describe-tasks --cluster probe --tasks "$t" --output json | jq -c '.tasks[0] | {lastStatus, stopCode, stoppedReason, exit: .containers[0].exitCode}'
echo "== a task exiting 3"
b="$(aws ecs run-task --cluster probe --task-definition bad --launch-type FARGATE --network-configuration "$net" --query 'tasks[0].taskArn' --output text)"
sleep 8
aws ecs describe-tasks --cluster probe --tasks "$b" --output json | jq -c '.tasks[0] | {lastStatus, stopCode, stoppedReason, containers: [.containers[] | {exitCode, reason}]}'
echo "== a service of 2, watched for 60 s"
aws ecs create-service --cluster probe --service-name web --task-definition long --desired-count 2 --launch-type FARGATE --network-configuration "$net" >/dev/null
for i in 1 2 3 4 5 6; do
  sleep 15
  aws ecs describe-services --cluster probe --services web --output json | jq -c '.services[0] | {runningCount, pendingCount, rollout: .deployments[0].rolloutState, events: [.events[0:2][]?.message]}'
done
aws ecs list-tasks --cluster probe --service-name web --output json | jq -c '.taskArns | length'
```

With and without a public IP:

```sh
#!/usr/bin/env bash
# ECS: does a task start without assignPublicIp? Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-ecs-3.sh
set -uo pipefail
aws ecs create-cluster --cluster-name probe >/dev/null
subnet="$(aws ec2 describe-subnets --query 'Subnets[0].SubnetId' --output text)"
aws ecs register-task-definition --family plain --requires-compatibilities FARGATE --network-mode awsvpc --cpu 256 --memory 512 \
  --container-definitions '[{"name":"app","image":"node:24-alpine","essential":true,"command":["node","-e","setInterval(() => console.log(1), 1000)"]}]' >/dev/null
for ip in ENABLED; do
  t="$(aws ecs run-task --cluster probe --task-definition plain --launch-type FARGATE --network-configuration "awsvpcConfiguration={subnets=[$subnet],assignPublicIp=$ip}" --query 'tasks[0].taskArn' --output text)"
  sleep 12
  printf 'assignPublicIp=%s: ' "$ip"
  aws ecs describe-tasks --cluster probe --tasks "$t" --output json | jq -c '.tasks[0] | {lastStatus, stopCode, stoppedReason, startedAt, stoppedAt, c: (.containers[0] | {lastStatus, exitCode, reason})}'
done
echo "== the same task with no network configuration at all"
t="$(aws ecs run-task --cluster probe --task-definition plain --launch-type FARGATE --query 'tasks[0].taskArn' --output text 2>&1)"
echo "$t" | head -2
```

## Plan

### Operations

- **Core:** ListClusters and DescribeClusters (Clusters), ListServices and DescribeServices
  (Services), ListTasks (running and stopped) and DescribeTasks (Tasks, a task's page),
  RunTask (Run task), StopTask, UpdateService (desired count, force new deployment),
  ListTaskDefinitionFamilies, ListTaskDefinitions and DescribeTaskDefinition (Task
  definitions).
- **Common:** CreateCluster, DeleteCluster, DeleteService (forced), DeregisterTaskDefinition,
  RegisterTaskDefinition from the JSON of a revision (New revision); CloudWatch Logs'
  GetLogEvents for a task's awslogs stream; EC2's DescribeSubnets for Run task's subnet.
- **Left out:** CreateService (a stack makes services, and this release never starts their
  tasks); container instances, capacity providers, ExecuteCommand, service revisions, task
  sets, daemons, gateways.

### Workflows

- What's in a cluster: Clusters (status, services, running and pending tasks), then a cluster's
  Services (desired, running, pending, task definition, deployment rollout) and Tasks.
- Run a task: Run task, a task definition revision, a count, a subnet, public IP on (with a note
  that this release starts only those), an optional command override; opens the task.
- Why it stopped: Tasks shows running and stopped together, each stopped one with its stop code
  and reason on the row; a task's page has each container's status, exit code and reason.
- Logs: a task's page reads each container's awslogs stream, polled while it runs.
- Scale: a service's row sets the desired count; Force new deployment, confirmed.
- Task definitions: families, a family's revisions, a revision's containers and JSON; New
  revision from the JSON; Deregister, confirmed.
- Stop a task, confirmed. Delete a cluster or a service, confirmed.

### Layouts

A. **Clusters, a cluster's page with Services and Tasks tabs, a task's page, and Task
   definitions (recommended).** Like Lambda and RDS: lists, detail pages, dialogs.

   ```
   ECS > Clusters > shop
   shop [ACTIVE]                                     [Run task] [Delete cluster]
   2 services · 1 running · 2 pending
   [Services] [Tasks]
   Task        Definition  Last status  Stop code / reason                  Started
   3f2a…       web:3       STOPPED      EssentialContainerExited · exit 0   18:05
   9c1e…       web:3       PENDING      —                                   18:06
   ```

B. **One page per service** with its tasks and logs. Matches AWS's service page, but on this
   release services never run tasks; tasks run on their own.

C. **Tasks across clusters as the main page.** Quick for "what ran", but clusters and services
   lose their place.

Size of A: 2 plain `.ts` files (map, task definitions) with tests, 8 pages, tabs and dialogs,
the client and hooks.

### Decision

Layout A, Claude's call (delegated, 2026-12-19). No new term or rule. `@aws-sdk/client-ecs`
was approved by Andrew on 2026-12-19, pinned to 3.1184.0.

## Build

Built 2026-12-19, layout A.

- `src/engine`: `@aws-sdk/client-ecs` 3.1184.0 as a dev dependency (types only), the `ECS`
  namespace in `src/sdk.ts`.
- `api/ecs/map.ts`: clusters, services (the primary deployment's rollout, events), tasks
  (stop code, reason, each container's exit code and reason, private IP), task definitions
  (containers, environment, ports, awslogs target); a task's awslogs stream
  (`prefix/container/task ID`); a revision's JSON keeping only what RegisterTaskDefinition
  takes, and reading it back; whether a stopped task failed. `client.ts`, `queries.ts`: the
  calls (Describe calls in batches of 10 services or 100 tasks) and hooks; a cluster's
  services and tasks poll every 3 s, a task until it stops; logs through CloudWatch Logs'
  client.
- `features/ecs/`: `clusters-page.tsx` (with Create cluster), `cluster-page.tsx`,
  `cluster-tabs.ts`, `services-tab.tsx` (desired count in place, Force new deployment,
  delete; a note when tasks stay pending), `tasks-tab.tsx` (running and stopped together, why
  each stopped on its row), `run-task-dialog.tsx` (latest revision, count, subnet, public IP on
  with the reason, command override), `task-page.tsx` (containers, each one's logs),
  `task-definitions-page.tsx` (families, revisions, containers, JSON, Register task definition
  from a starter, New revision, Deregister), `run.ts`, `task-status.tsx`. Routes in
  `router.tsx`, the entry in `service-views.ts` (Containers, `BoxesIcon`).
- Tests: `test/ecs-map.test.ts`. Smoke: a cluster; a task definition registered from the
  starter; a task run from it, which stops (its container exits, or its image can't be pulled
  without Docker) with the reason on its page; the task on the cluster's Tasks tab.

Left for the next iteration: Create service (once a release starts a service's tasks); a
service's own page with its deployments and events; a diff between two revisions; ExecuteCommand.

## Iterations

None yet.
