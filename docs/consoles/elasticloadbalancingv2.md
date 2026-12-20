# Load balancers console (`elasticloadbalancingv2`)

Status: done (iteration 1)
Release: 1.0.1296 · Category: Compute · Custom console: Load balancers (`/elb/load-balancers`),
a load balancer's page (`/elb/load-balancers/$lb`: Listeners and rules, Route tester,
Attributes, Tags) and Target groups (`/elb/target-groups`)

## Research

### Model

51 operations, all implemented (Query protocol, API 2015-12-01). The model binds no model
resources; everything is addressed by ARN: load balancers, listeners, rules, target groups.

The nouns that matter for a console:

- LoadBalancer: `CreateLoadBalancer` (application, network, gateway), `DescribeLoadBalancers`,
  `DeleteLoadBalancer`, attributes (`Describe…`, `ModifyLoadBalancerAttributes`)
- Listener: `CreateListener` (port, protocol, default actions), `DescribeListeners`,
  `ModifyListener`, `DeleteListener`
- Rule: `CreateRule` (priority, conditions, actions), `DescribeRules`, `ModifyRule`,
  `SetRulePriorities`, `DeleteRule`. Conditions: path pattern, host header, HTTP header, method,
  query string, source IP; actions: forward (weighted), redirect, fixed response, authenticate
- TargetGroup: `CreateTargetGroup` (instance, ip, lambda, alb), `DescribeTargetGroups`,
  attributes, `RegisterTargets`, `DeregisterTargets`, `DescribeTargetHealth` (state, reason
  code, description)
- Tags, SSL policies, certificates, trust stores, capacity reservations: rare here

Resource types: `AWS::ElasticLoadBalancingV2::LoadBalancer`, `Listener`, `ListenerRule`,
`TargetGroup`, `ListenerCertificate`, `TrustStore`, all created.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-19):
GitHub code search counts (`"<Op>Command" "elastic-load-balancing-v2" language:TypeScript`) and
what the CDK's constructs create.

| Operation | Hits | Operation | Hits |
| --- | --- | --- | --- |
| DescribeLoadBalancers | 289 | CreateListener | 77 |
| DescribeTargetGroups | 221 | CreateRule | 62 |
| DescribeTargetHealth | 162 | DeregisterTargets | 57 |
| DescribeListeners | 115 | DescribeLoadBalancerAttributes | 51 |
| CreateTargetGroup | 102 | ModifyListener | 45 |
| RegisterTargets | 85 | ModifyRule | 36 |
| DescribeRules | 78 | ModifyTargetGroupAttributes | 28 |
| CreateLoadBalancer | 78 | SetRulePriorities | 17 |

- **The CDK**
  ([aws_elasticloadbalancingv2](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_elasticloadbalancingv2-readme.html),
  [targets](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_elasticloadbalancingv2_targets-readme.html)):
  `ApplicationLoadBalancer` with `addListener` and `addTargets` (a target group and a forward
  rule; the one without conditions is the default action); `ListenerAction.forward`,
  `weightedForward`, `fixedResponse`, `redirect`; conditions by host, path, header, method,
  query, source IP; health checks; `LambdaTarget` adds an `AWS::Lambda::Permission` for
  `elasticloadbalancing.amazonaws.com`. `NetworkLoadBalancer`. No custom resource.
  `ApplicationLoadBalancedFargateService` (ECS patterns) builds one in front of a service.

Tiers:

- **Core:** DescribeLoadBalancers, DescribeTargetGroups, DescribeTargetHealth,
  DescribeListeners, DescribeRules
- **Common:** RegisterTargets, DeregisterTargets, ModifyRule, SetRulePriorities, attributes,
  DeleteLoadBalancer, tags
- **Rare or production-only:** creating load balancers and listeners by hand (a stack does),
  certificates, SSL policies, trust stores, capacity reservations, authentication actions

### Use cases

Most frequent first, for a person running the emulator locally:

1. See what a stack's load balancer routes: each listener, its rules in priority order, their
   conditions and actions, and where they forward.
2. Find out which rule a request would match (a method, a host, a path, headers), and where it
   goes.
3. Check target health: each target's state and reason (unhealthy, unused, health checks off).
4. Call the load balancer: its address on this machine, ready to curl.
5. Register or deregister a target; change a rule's priority.
6. Read its attributes and tags; delete it.

### How AWS presents it

Research agent, 2026-12-19
([health checks](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/target-group-health-checks.html),
[target health](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/check-target-health.html),
[rules](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/listener-update-rules.html),
[resource map](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/view-resource-map.html)):

- A load balancer's **Listeners and rules**, then a listener's rules with conditions, actions
  and priorities (Reprioritize rules makes priorities editable); the default rule has no
  conditions.
- **Resource map:** listeners, rules, target groups and targets as columns, the path of a
  selection highlighted, an "Unhealthy target map" view.
- A target group's **Targets** with status and status details (reason codes:
  `Elb.InitialHealthChecking`, `Target.ResponseCodeMismatch`, `Target.Timeout`,
  `Target.NotInUse`, `Target.HealthCheckDisabled`, …); **Health checks** settings.
- Attributes as key and value pairs.

### How others present it

- **HAProxy stats** and **Envoy admin**: each server's state, its last check and why it failed.
- **Traefik dashboard**: routers, then services, then servers with health.
- **Google Cloud URL maps**: host rules and path matchers, with tests of host and path against
  the expected backend.
- **Azure Application Gateway**: backend health with each probe's error.
- Worth taking: a route tester (a request in, the matching rule and its action out, with each
  rule's conditions marked); listener, rules, target groups and targets on one page with
  health; reason codes in words.

### Probe

Run 2026-12-19 on 1.0.1296 (the script below; its Lambda package as in the API Gateway REST
probe). Results:

- **A load balancer listens for real:** CreateLoadBalancer answers `provisioning`, then
  `active`, with a **DNS name of `127.0.0.1:<port>`**, a port of its own on this machine. A
  plain HTTP request to it is routed by the listener's rules.
- **Routing as AWS:** a path pattern forwarding to a Lambda target group invokes the function
  (its ALB event), a fixed response answers with its status and body, a redirect answers 301;
  the instance also routes a request whose Host is the DNS name.
- **Health checks run:** a Lambda target with no health check is `unavailable`,
  `Target.HealthCheckDisabled`, and `unused`, `Target.NotInUse`, before a listener uses its
  group; an IP target nobody listens at turns `unhealthy`, `Target.Timeout`, and forwarding to
  it answers 502.
- **Validation as AWS:** an IP target outside the VPC's CIDR is refused; a target group in use
  can't be deleted.
- Listeners, rules (`CreateRule`, `DescribeRules` with the default rule last,
  `SetRulePriorities`, `ModifyRule`), attributes, deregistration, tags and deletion all behave
  as AWS. Priorities come back as strings (`"10"`, `"default"`), as on AWS.

The probe script, to run again on a new release (it needs `jq`, and `fn/fn.zip` from the API
Gateway REST probe):

```sh
#!/usr/bin/env bash
# Probes Elastic Load Balancing v2 on a throwaway emulator: the core and common
# operations in a realistic order, and whether and where it routes requests.
# Needs fn/fn.zip (see probe-apigateway.sh) beside it. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-elbv2.sh
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
elb() { aws elbv2 "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
get() { curl -sk -m 5 -o /tmp/elb-body -w '%{http_code}' "$@"; printf ' %s\n' "$(head -c 200 /tmp/elb-body)"; }

vpc="$(aws ec2 describe-vpcs --query 'Vpcs[0].VpcId' --output text)"
subnets="$(aws ec2 describe-subnets --filters Name=vpc-id,Values="$vpc" --query 'Subnets[0:2].SubnetId' --output text)"
sg="$(aws ec2 create-security-group --group-name probe-alb --description probe --vpc-id "$vpc" --query GroupId --output text)"
echo "vpc $vpc subnets $subnets sg $sg"

step "CreateLoadBalancer (ALB, internet-facing): provisioning -> active; DNS name"
alb="$(aws elbv2 create-load-balancer --name probe-alb --subnets $subnets --security-groups "$sg" --scheme internet-facing --type application --output json 2>&1)"
echo "$alb" | jq -c '.LoadBalancers[0] | {State, DNSName, Scheme, Type, CanonicalHostedZoneId}' 2>/dev/null || echo "$alb" | head -3
arn="$(echo "$alb" | jq -r '.LoadBalancers[0].LoadBalancerArn')"
dns="$(echo "$alb" | jq -r '.LoadBalancers[0].DNSName')"
sleep 2
elb describe-load-balancers --load-balancer-arns "$arn" | jq -c '.LoadBalancers[0] | {State, AvailabilityZones: [.AvailabilityZones[].ZoneName]}'
elb describe-load-balancer-attributes --load-balancer-arn "$arn" | jq -c '[.Attributes[] | "\(.Key)=\(.Value)"] | .[0:6]'

step "Target groups: a Lambda one (with the permission) and an IP one with a health check"
aws iam create-role --role-name probe-l --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' >/dev/null
fn="$(aws lambda create-function --function-name probe-alb-fn --runtime nodejs22.x --handler index.handler \
  --role arn:aws:iam::000000000000:role/probe-l --zip-file "fileb://$here/fn/fn.zip" --query FunctionArn --output text)"
tgl="$(aws elbv2 create-target-group --name probe-lambda --target-type lambda --query 'TargetGroups[0].TargetGroupArn' --output text)"
aws lambda add-permission --function-name probe-alb-fn --statement-id elb --action lambda:InvokeFunction \
  --principal elasticloadbalancing.amazonaws.com --source-arn "$tgl" >/dev/null
elb register-targets --target-group-arn "$tgl" --targets Id="$fn" | jq -c .
tgi="$(aws elbv2 create-target-group --name probe-ip --protocol HTTP --port 8080 --vpc-id "$vpc" --target-type ip \
  --health-check-path /health --health-check-interval-seconds 5 --query 'TargetGroups[0].TargetGroupArn' --output text)"
elb register-targets --target-group-arn "$tgi" --targets Id=10.0.0.10,Port=8080 Id=10.0.0.11 | jq -c .
elb describe-target-groups --load-balancer-arn "$arn" | jq -c '.TargetGroups | length'
elb describe-target-groups --target-group-arns "$tgi" | jq -c '.TargetGroups[0] | {TargetType, Protocol, Port, HealthCheckPath, Matcher, HealthyThresholdCount}'

step "DescribeTargetHealth: states and reason codes, now and after 12 s"
elb describe-target-health --target-group-arn "$tgl" | jq -c '[.TargetHealthDescriptions[] | {id: .Target.Id, s: .TargetHealth}]'
elb describe-target-health --target-group-arn "$tgi" | jq -c '[.TargetHealthDescriptions[] | {id: .Target.Id, port: .Target.Port, s: .TargetHealth}]'

step "Listener on 80: default fixed response; rules: /api/* -> Lambda, header x-env=test -> IP group, /old -> redirect"
lst="$(aws elbv2 create-listener --load-balancer-arn "$arn" --protocol HTTP --port 80 \
  --default-actions 'Type=fixed-response,FixedResponseConfig={StatusCode=404,ContentType=text/plain,MessageBody=no route}' --query 'Listeners[0].ListenerArn' --output text)"
elb create-rule --listener-arn "$lst" --priority 10 --conditions Field=path-pattern,Values='/api/*' --actions Type=forward,TargetGroupArn="$tgl" | jq -c '.Rules[0] | {Priority, IsDefault}'
elb create-rule --listener-arn "$lst" --priority 20 --conditions 'Field=http-header,HttpHeaderConfig={HttpHeaderName=x-env,Values=[test]}' --actions Type=forward,TargetGroupArn="$tgi" | jq -c '.Rules[0].Priority'
elb create-rule --listener-arn "$lst" --priority 30 --conditions Field=path-pattern,Values=/old --actions 'Type=redirect,RedirectConfig={Path=/new,StatusCode=HTTP_301}' | jq -c '.Rules[0].Priority'
elb describe-listeners --load-balancer-arn "$arn" | jq -c '[.Listeners[] | {Port, Protocol, def: .DefaultActions[0].Type}]'
elb describe-rules --listener-arn "$lst" | jq -c '[.Rules[] | {Priority, conditions: [.Conditions[] | {Field, v: (.Values // .PathPatternConfig.Values // .HttpHeaderConfig.Values)}], action: .Actions[0].Type}]'
step "SetRulePriorities, ModifyRule"
r10="$(aws elbv2 describe-rules --listener-arn "$lst" --output json | jq -r '.Rules[] | select(.Priority == "10") | .RuleArn')"
elb set-rule-priorities --rule-priorities RuleArn="$r10",Priority=5 | jq -c '[.Rules[] | .Priority]'
elb modify-rule --rule-arn "$r10" --conditions Field=path-pattern,Values='/api/*','/v1/*' | jq -c '.Rules[0].Conditions[0].Values'

step "Does the ALB route? Try the DNS name and the instance with a Host header"
echo "dns: $dns"
printf 'http://%s/api/x: ' "$dns"; get "http://$dns/api/x"
ep="$EMULATOR_ENDPOINT"
printf 'instance, Host %s, /api/x: ' "$dns"; get -H "Host: $dns" "$ep/api/x"
printf 'instance, Host, /nothing: ' ; get -H "Host: $dns" "$ep/nothing"
printf 'instance, Host, /old: '; get -H "Host: $dns" "$ep/old"
printf 'instance /_aws/elb/...: '; get "$ep/_aws/elb/probe-alb/api/x"
sleep 10
step "Target health after 12 s"
elb describe-target-health --target-group-arn "$tgl" | jq -c '[.TargetHealthDescriptions[] | .TargetHealth]'
elb describe-target-health --target-group-arn "$tgi" | jq -c '[.TargetHealthDescriptions[] | .TargetHealth]'

step "Deregister; attributes; tags; delete"
elb deregister-targets --target-group-arn "$tgi" --targets Id=10.0.0.11 | jq -c .
elb describe-target-health --target-group-arn "$tgi" | jq -c '[.TargetHealthDescriptions[] | {id: .Target.Id, s: .TargetHealth.State}]'
elb modify-target-group-attributes --target-group-arn "$tgi" --attributes Key=deregistration_delay.timeout_seconds,Value=5 | jq -c '[.Attributes[] | select(.Key=="deregistration_delay.timeout_seconds")]'
elb add-tags --resource-arns "$arn" --tags Key=env,Value=probe | jq -c .
elb describe-tags --resource-arns "$arn" | jq -c '.TagDescriptions[0].Tags'
elb delete-target-group --target-group-arn "$tgi" | head -2
elb delete-load-balancer --load-balancer-arn "$arn" | jq -c .
elb describe-load-balancers | jq -c '[.LoadBalancers[].LoadBalancerName]'
```

## Plan

### Operations

- **Core:** DescribeLoadBalancers (the list, and a load balancer's page), DescribeListeners and
  DescribeRules (Listeners and rules, Route tester), DescribeTargetGroups and
  DescribeTargetHealth (Target groups, and each forward's targets).
- **Common:** SetRulePriorities (move a rule up or down), DeleteRule, RegisterTargets and
  DeregisterTargets (Target groups), DescribeLoadBalancerAttributes, DescribeTags,
  DeleteLoadBalancer, DeleteTargetGroup.
- **Left out:** creating load balancers, listeners, rules and target groups (a stack does it;
  the generic console has them), certificates, SSL policies, trust stores, authentication
  actions, editing attributes.

### Workflows

- What it routes: a load balancer's page lists each listener with its rules in priority order:
  conditions in words, the action (forward with weights, redirect, fixed response), and for a
  forward its target group's targets with their health.
- Which rule matches: Route tester takes a listener, method, host, path, query and headers;
  each rule shows whether each of its conditions matched, the first match is marked, with its
  action (wildcards in paths and hosts, case as ALB compares them).
- Call it: its address (`http://127.0.0.1:<port>`) with copy, and a curl line per listener.
- Targets: Target groups lists each group with its targets, state and reason in words; register
  an IP or a Lambda target, deregister one.
- Reorder: a rule moves up or down (SetRulePriorities swaps two priorities); delete a rule,
  confirmed.

### Layouts

A. **Load balancers, a load balancer's page with tabs, and Target groups (recommended).** Like
   the WAF console's rules list, with a tester as CloudFront's path tester.

   ```
   Load balancers > shop-alb
   shop-alb [active] application · internet-facing        http://127.0.0.1:37869 ⧉
   [Listeners and rules] [Route tester] [Attributes] [Tags]
   HTTP :80
    10  path is /api/*            → forward probe-lambda (1 target: unavailable)   ↑ ↓ 🗑
    20  header x-env is test      → forward probe-ip (1 unhealthy: Timeout)        ↑ ↓ 🗑
    30  path is /old              → redirect 301 to /new
    default                       → fixed response 404 "no route"
   ```

B. **A resource map** (listeners, rules, target groups, targets as columns). Faithful to AWS's
   newer view, but needs a drawing component the app doesn't have.

C. **Target groups first**, health on top. Good for "is it healthy", poor for "where does it
   route".

Size of A: 2 plain `.ts` files (map, routing) with tests, 7 pages, tabs and dialogs, the client
and hooks.

### Decision

Layout A, Claude's call (delegated, 2026-12-19). No new term or rule.
`@aws-sdk/client-elastic-load-balancing-v2` was approved by Andrew on 2026-12-19, pinned to
3.1184.0. The route tester evaluates rules in the app: the renderer can't send HTTP, and the
engine has no method for it.

## Build

Built 2026-12-19, layout A.

- `src/engine`: `@aws-sdk/client-elastic-load-balancing-v2` 3.1184.0 as a dev dependency (types
  only), the `ElasticLoadBalancingV2` namespace in `src/sdk.ts`.
- `api/elb/routing.ts`: which rule a request matches, as an ALB decides (priority order, every
  condition, any value; paths with case, hosts, header values and query values without;
  `*` and `?`; CIDR blocks), and conditions in words. `map.ts`: load balancers, listeners,
  rules with their answering action (weighted forwards, redirects, fixed responses), target
  groups, health with reason codes in words, attributes. `client.ts`, `queries.ts`: the calls
  (every page, by `Marker`) and hooks; health polls every 5 s, a provisioning load balancer
  every second.
- `features/elb/`: `load-balancers-page.tsx`, `load-balancer-page.tsx` (its address on this
  machine; attributes and tags), `lb-tabs.ts`, `listeners-tab.tsx` (rules in order, a curl line,
  move up or down, delete), `action-label.tsx` (a forward's groups with their health),
  `route-tester-tab.tsx`, `target-groups-page.tsx` (targets, health, why; register,
  deregister). Routes in `router.tsx`, the entry in `service-views.ts` (Compute, `SplitIcon`,
  labelled ELB so its pages keep their own names). The route tester reads headers with
  `parseHeaders` (`src/lib/headers.ts`), shared with the REST API console.
- Tests: `test/elb-routing.test.ts`. Smoke: a load balancer, a target group with an IP target,
  a listener with a fixed response and a path rule, made through the bridge's `call` (as a
  stack would leave them); the rules read in words; the route tester marking rule 10 for
  `/api/orders`; the target on Target groups.
- The smoke test's CloudFront step now closes its toasts before Show JSON: one covered the
  button in a run.

Left for the next iteration: creating a load balancer, listener, rule and target group;
editing rule conditions and actions; editing attributes; a request sent to the load balancer
itself (the renderer can't reach the network, so it would need an engine method).

## Iterations

None yet.
