# EKS console (`eks`)

Status: done (iteration 1)
Release: 1.0.1296 · Category: Containers · Custom console: Clusters (`/eks/clusters`) and a
cluster's page (`/eks/clusters/$cluster`: Overview, Compute, Add-ons, Access, Updates)

## Research

### Model

70 operations, all implemented (REST JSON, API 2017-11-01). The model binds no model
resources; everything hangs off a cluster's name.

The nouns that matter for a console:

- Cluster: `CreateCluster`, `DescribeCluster` (endpoint, CA, OIDC issuer, VPC config, access
  config, network config, logging), `ListClusters`, `DeleteCluster`, `UpdateClusterConfig`,
  `UpdateClusterVersion`, `DescribeClusterVersions`
- Nodegroup: `CreateNodegroup`, `DescribeNodegroup` (scaling, instance types, AMI, labels, taints,
  health), `ListNodegroups`, `UpdateNodegroupConfig`, `UpdateNodegroupVersion`, `DeleteNodegroup`
- Update: `ListUpdates`, `DescribeUpdate` (type, status, params, errors)
- Addon: `CreateAddon`, `DescribeAddon`, `ListAddons`, `UpdateAddon`, `DeleteAddon`,
  `DescribeAddonVersions` (by Kubernetes version, with the default)
- Access entries and policies: `CreateAccessEntry`, `ListAccessEntries`,
  `AssociateAccessPolicy`, `ListAssociatedAccessPolicies`, `ListAccessPolicies`
- Fargate profiles, pod identity associations, identity provider configs, insights, tags
- Rare here: EKS Anywhere subscriptions, capabilities, certificate authorities, cluster
  registration

Resource types: `AWS::EKS::Cluster`, `Nodegroup`, `Addon`, `AccessEntry`,
`PodIdentityAssociation` and `IdentityProviderConfig` are created; **`AWS::EKS::FargateProfile`
is not**.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-19):
GitHub code search counts (`"<Op>Command" "client-eks" language:TypeScript`), CLI phrases in
code, and what the CDK's constructs create.

| Operation | Hits | Operation | Hits |
| --- | --- | --- | --- |
| DescribeCluster | 192 | ListAddons | 26 |
| ListClusters | 128 | DescribeAddon | 24 |
| CreateCluster | 122 | AssociateAccessPolicy | 22 |
| CreateFargateProfile | 79 | DescribeAddonVersions | 19 |
| DeleteCluster | 76 | CreateAccessEntry | 19 |
| DescribeNodegroup | 67 | ListAccessEntries | 18 |
| ListNodegroups | 57 | CreateAddon | 18 |
| UpdateClusterVersion | 56 | CreatePodIdentityAssociation | 13 |
| CreateNodegroup, UpdateNodegroupConfig | 28, 26 | | |

The CLI phrase `aws eks update-kubeconfig` appears 58,816 times in code, four times the next
(`aws eks describe-cluster`, 15,984): the thing people do most is get a kubeconfig.

- **The CDK** (research agent, from `aws-cdk-lib/aws-eks` and `aws-eks-v2` sources): the older
  `aws_eks` makes the cluster, Fargate profiles, manifests and Helm charts through custom
  resources (`Custom::AWSCDK-EKS-Cluster` and others), so stripping them leaves no cluster;
  `aws_eks_v2` makes a native `AWS::EKS::Cluster` and `AWS::EKS::FargateProfile`, access entries
  (API authentication mode), Auto Mode capacity by default, and needs a kubectl handler only for
  manifests. A v2 stack deploys here natively, except its Fargate profiles.

Tiers:

- **Core:** DescribeCluster, ListClusters, a kubeconfig (update-kubeconfig), ListNodegroups,
  DescribeNodegroup
- **Common:** UpdateNodegroupConfig (scaling), UpdateClusterVersion, ListUpdates and
  DescribeUpdate, add-ons and their versions, access entries and policies, insights, DeleteCluster
- **Rare or production-only:** creating clusters by hand (a stack does), identity providers,
  encryption config, EKS Anywhere, capabilities, certificate authorities, cluster registration

### Use cases

Most frequent first, for a person running the emulator locally:

1. Point kubectl at a stack's cluster: a kubeconfig for this instance.
2. See a cluster's settings: version, endpoint, networking, access mode, OIDC issuer.
3. See its node groups and scale one.
4. Upgrade the version one minor at a time, and follow the update.
5. See its add-ons, and which versions fit its Kubernetes version.
6. See who may reach it: access entries and their policies.
7. Read what insights flag (version skew, add-on compatibility).

### How AWS presents it

Research agent, 2026-12-19
([update cluster](https://docs.aws.amazon.com/eks/latest/userguide/update-cluster.html),
[kubeconfig](https://docs.aws.amazon.com/eks/latest/userguide/create-kubeconfig.html),
[node groups](https://docs.aws.amazon.com/eks/latest/userguide/update-managed-node-group.html),
[access entries](https://docs.aws.amazon.com/eks/latest/userguide/creating-access-entries.html),
[add-ons](https://docs.aws.amazon.com/eks/latest/userguide/updating-an-add-on.html)):

- Clusters list with Upgrade now; a cluster's Compute (node groups, Fargate profiles), Access
  (access entries), Add-ons, Observability, Resources (Kubernetes objects), and a Connect button
  opening CloudShell with kubectl.
- Upgrades go one minor version at a time: UpdateClusterVersion, then DescribeUpdate until
  Successful; then node groups, then add-ons.
- Edit node group: min, desired and max size, labels, taints, max unavailable.
- Add-ons: a version picker from DescribeAddonVersions, the default marked.

### How others present it

- **Azure Kubernetes Service** upgrades: control plane only, or with node pools; allowed targets listed; no
  skipping minors. **GKE**: Upgrade available beside the version; node pools separately.
- **Lens**, **k9s**, **Headlamp**, **Rancher**: they all start from a kubeconfig.
- Worth taking: a Connect panel with ready-to-paste lines; the next minor version only, with the
  skew of node groups and add-ons; scaling with min, desired and max checked together; add-on
  versions for the cluster's version, default marked.

### Probe

Run 2026-12-19 on 1.0.1296 (the scripts below). Results:

- **Versions:** DescribeClusterVersions lists 1.32 to 1.37, 1.36 the default; extended support
  marked.
- **CreateCluster** answers CREATING, then ACTIVE within seconds, with **an endpoint of its own,
  `https://127.0.0.1:<port>`**, a CA, an OIDC issuer on the instance, the access config, the VPC
  and network config.
- **The endpoint is a small Kubernetes API.** Without a token it answers 401 as a Kubernetes
  Status; with a token from `aws eks get-token`, `/version` gives `v1.36.0-eks-…`, namespaces
  list (4), and a Deployment posted to it is created, with its pod Pending. `aws eks
  update-kubeconfig` writes a working kubeconfig (server, CA, an exec of `aws eks get-token`).
- **Node groups** go CREATING to ACTIVE, launch EC2 instances (2 for a desired size of 2), keep
  labels and instance types; UpdateNodegroupConfig makes a ConfigUpdate (InProgress, then
  Successful) and applies the scaling; min above desired is refused, as AWS.
- **UpdateClusterVersion** to the next minor is Successful within seconds and the cluster's
  version moves; ListUpdates lists it.
- **Insights** are worked out: node group version skew, add-on versions not published for a
  version.
- **Add-ons:** DescribeAddonVersions lists versions with the default for the cluster's version;
  CreateAddon goes CREATING to ACTIVE.
- **Access:** access entries (the creator's and service roles listed too), access policies,
  associations with a namespace scope.
- **A Fargate profile is refused on a public subnet** ("not a private subnet"), as AWS; the
  instance's default subnets are public.
- **DeleteCluster** is refused while node groups exist (`ResourceInUseException`); node groups,
  add-ons and the cluster delete through DELETING.

The probe scripts, to run again on a new release (they need `jq`):

```sh
#!/usr/bin/env bash
# Probes EKS on a throwaway emulator: the core and common operations in a
# realistic order, and whether the cluster's endpoint answers. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-eks.sh
set -uo pipefail
eks() { aws eks "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
wait_status() { # wait_status <describe-cmd...> -- polls .status until ACTIVE, 60 s at most
  for _ in $(seq 1 30); do
    s="$("$@" --output json 2>&1 | jq -r '.. | .status? // empty' | head -1)"
    [ "$s" = ACTIVE ] && { echo "ACTIVE"; return; }
    sleep 2
  done
  echo "stayed $s"
}
role() { aws iam create-role --role-name "$1" --assume-role-policy-document "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Principal\":{\"Service\":\"$2\"},\"Action\":\"sts:AssumeRole\"}]}" --query Role.Arn --output text; }
crole="$(role probe-eks-cluster eks.amazonaws.com)"
nrole="$(role probe-eks-node ec2.amazonaws.com)"
prole="$(role probe-eks-pods eks-fargate-pods.amazonaws.com)"
subnets="$(aws ec2 describe-subnets --query 'Subnets[0:2].SubnetId' --output text | tr '\t' ',')"

step "DescribeClusterVersions: which Kubernetes versions, the default"
eks describe-cluster-versions | jq -c '[.clusterVersions[]? | {clusterVersion, defaultVersion, status}] | .[0:6]'

step "CreateCluster: CREATING -> ACTIVE; endpoint, CA, OIDC issuer, access config"
eks create-cluster --name probe --role-arn "$crole" --resources-vpc-config "subnetIds=$subnets" \
  --access-config authenticationMode=API_AND_CONFIG_MAP --tags env=probe | jq -c '.cluster | {status, version}'
printf 'cluster: '; wait_status aws eks describe-cluster --name probe
eks describe-cluster --name probe | jq -c '.cluster | {status, version, platformVersion, endpoint, ca: (.certificateAuthority.data | length), oidc: .identity.oidc.issuer, accessConfig, vpc: .resourcesVpcConfig | {subnetIds, endpointPublicAccess, clusterSecurityGroupId}, kubernetesNetworkConfig, logging: .logging.clusterLogging[0]}'
ep="$(aws eks describe-cluster --name probe --query cluster.endpoint --output text)"
step "Does the endpoint answer the Kubernetes API?"
curl -sk -m 5 -o /tmp/eks-body -w '%{http_code}\n' "$ep/version"; head -c 200 /tmp/eks-body; echo
curl -sk -m 5 -o /tmp/eks-body -w '%{http_code}\n' "$ep/api/v1/namespaces"; head -c 200 /tmp/eks-body; echo
step "update-kubeconfig dry run"
aws eks update-kubeconfig --name probe --dry-run 2>&1 | head -30

step "Node group: CREATING -> ACTIVE; scaling; UpdateNodegroupConfig makes an update"
eks create-nodegroup --cluster-name probe --nodegroup-name ng-1 --node-role "$nrole" --subnets ${subnets//,/ } \
  --scaling-config minSize=1,maxSize=3,desiredSize=2 --instance-types t3.medium --labels team=probe | jq -c '.nodegroup | {status, version, releaseVersion}'
printf 'nodegroup: '; wait_status aws eks describe-nodegroup --cluster-name probe --nodegroup-name ng-1
eks describe-nodegroup --cluster-name probe --nodegroup-name ng-1 | jq -c '.nodegroup | {status, scalingConfig, instanceTypes, amiType, capacityType, labels, health, resources: (.resources.autoScalingGroups | length)}'
upd="$(aws eks update-nodegroup-config --cluster-name probe --nodegroup-name ng-1 --scaling-config minSize=0,maxSize=5,desiredSize=3 --query update.id --output text)"
eks describe-update --name probe --nodegroup-name ng-1 --update-id "$upd" | jq -c '.update | {type, status, params}'
sleep 3
eks describe-update --name probe --nodegroup-name ng-1 --update-id "$upd" | jq -c '.update.status'
eks describe-nodegroup --cluster-name probe --nodegroup-name ng-1 | jq -c '.nodegroup.scalingConfig'
eks update-nodegroup-config --cluster-name probe --nodegroup-name ng-1 --scaling-config minSize=4,maxSize=2,desiredSize=3 | head -2
aws ec2 describe-instances --output json | jq -c '[.Reservations[].Instances[] | {InstanceType, State: .State.Name}] | length'
step "Add-ons: versions for the cluster's version, CreateAddon, DescribeAddon"
v="$(aws eks describe-cluster --name probe --query cluster.version --output text)"
eks describe-addon-versions --kubernetes-version "$v" --addon-name vpc-cni | jq -c '[.addons[0].addonVersions[0:3][] | {addonVersion, default: [.compatibilities[] | select(.clusterVersion=="'"$v"'") | .defaultVersion][0]}]'
eks describe-addon-versions --kubernetes-version "$v" | jq -c '[.addons[].addonName] | .[0:12]'
eks create-addon --cluster-name probe --addon-name vpc-cni | jq -c '.addon | {status, addonVersion}'
printf 'addon: '; wait_status aws eks describe-addon --cluster-name probe --addon-name vpc-cni
eks list-addons --cluster-name probe | jq -c .
step "Access entries and access policies"
eks list-access-policies | jq -c '[.accessPolicies[].name] | .[0:6]'
eks create-access-entry --cluster-name probe --principal-arn "$nrole" --type STANDARD --username dev --kubernetes-groups devs | jq -c '.accessEntry | {principalArn, type, username, kubernetesGroups}'
eks associate-access-policy --cluster-name probe --principal-arn "$nrole" --policy-arn arn:aws:eks::aws:cluster-access-policy/AmazonEKSViewPolicy --access-scope type=namespace,namespaces=default | jq -c '.associatedAccessPolicy | {policyArn, accessScope}'
eks list-access-entries --cluster-name probe | jq -c .
eks list-associated-access-policies --cluster-name probe --principal-arn "$nrole" | jq -c '[.associatedAccessPolicies[] | {policyArn, accessScope}]'
step "Fargate profile"
eks create-fargate-profile --cluster-name probe --fargate-profile-name fp --pod-execution-role-arn "$prole" --selectors namespace=default --subnets ${subnets//,/ } | jq -c '.fargateProfile | {status, selectors}'
step "UpdateClusterVersion: next minor; ListUpdates"
next="$(echo "$v" | awk -F. '{print $1"."$2+1}')"
cu="$(aws eks update-cluster-version --name probe --kubernetes-version "$next" --query update.id --output text 2>&1)"
echo "update: $cu"
sleep 3
eks describe-update --name probe --update-id "$cu" | jq -c '.update | {type, status, params}'
eks describe-cluster --name probe | jq -c '.cluster | {status, version}'
eks list-updates --name probe | jq -c .
step "Pod identity, insights, tags"
eks list-insights --cluster-name probe | jq -c '[.insights[]? | {name, insightStatus}] | .[0:3]' 2>&1 | head -2
eks list-tags-for-resource --resource-arn "$(aws eks describe-cluster --name probe --query cluster.arn --output text)" | jq -c .
step "DeleteCluster with a node group: AWS refuses (ResourceInUseException)"
eks delete-cluster --name probe | head -2
eks delete-nodegroup --cluster-name probe --nodegroup-name ng-1 | jq -c '.nodegroup.status'
sleep 3
eks list-nodegroups --cluster-name probe | jq -c .
eks delete-fargate-profile --cluster-name probe --fargate-profile-name fp | jq -c '.fargateProfile.status' 2>&1 | head -1
eks delete-addon --cluster-name probe --addon-name vpc-cni | jq -c '.addon.status'
sleep 3
eks delete-cluster --name probe | jq -c '.cluster.status'
sleep 3
eks list-clusters | jq -c .
```

A Fargate profile's error, and the Kubernetes API with a token:

```sh
#!/usr/bin/env bash
# EKS follow-up: a Fargate profile's error, and whether the endpoint takes an
# `aws eks get-token` token. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-eks-2.sh
set -uo pipefail
role() { aws iam create-role --role-name "$1" --assume-role-policy-document "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Principal\":{\"Service\":\"$2\"},\"Action\":\"sts:AssumeRole\"}]}" --query Role.Arn --output text; }
crole="$(role c eks.amazonaws.com)"; prole="$(role p eks-fargate-pods.amazonaws.com)"
subnets="$(aws ec2 describe-subnets --query 'Subnets[0:2].SubnetId' --output text)"
aws eks create-cluster --name probe --role-arn "$crole" --resources-vpc-config "subnetIds=${subnets//$'\t'/,}" >/dev/null
for _ in $(seq 1 30); do [ "$(aws eks describe-cluster --name probe --query cluster.status --output text)" = ACTIVE ] && break; sleep 2; done
echo "== Fargate profile, raw"
aws eks create-fargate-profile --cluster-name probe --fargate-profile-name fp --pod-execution-role-arn "$prole" --selectors namespace=default --subnets $subnets --output json 2>&1 | head -6
echo "== get-token, then the API with it"
ep="$(aws eks describe-cluster --name probe --query cluster.endpoint --output text)"
tok="$(aws eks get-token --cluster-name probe --output json | jq -r .status.token)"
echo "token: ${tok:0:24}…"
for p in /version /api/v1/namespaces /api/v1/nodes /apis/apps/v1/deployments; do
  printf '%s: ' "$p"; curl -sk -m 5 -H "Authorization: Bearer $tok" -o /tmp/k -w '%{http_code} ' "$ep$p"; jq -c '{kind, n: (.items | length? // null), gitVersion}' /tmp/k 2>/dev/null || head -c 120 /tmp/k; echo
done
echo "== a deployment through the API"
curl -sk -m 5 -H "Authorization: Bearer $tok" -H 'Content-Type: application/json' -X POST "$ep/apis/apps/v1/namespaces/default/deployments" \
  -d '{"apiVersion":"apps/v1","kind":"Deployment","metadata":{"name":"web"},"spec":{"replicas":1,"selector":{"matchLabels":{"app":"web"}},"template":{"metadata":{"labels":{"app":"web"}},"spec":{"containers":[{"name":"web","image":"nginx"}]}}}}' -o /tmp/k -w '%{http_code}\n'; jq -c '{kind, name: .metadata.name}' /tmp/k 2>/dev/null
curl -sk -m 5 -H "Authorization: Bearer $tok" "$ep/api/v1/namespaces/default/pods" | jq -c '[.items[]? | {name: .metadata.name, phase: .status.phase}]'
```

## Plan

### Operations

- **Core:** ListClusters and DescribeCluster (Clusters, Overview), ListNodegroups and
  DescribeNodegroup (Compute).
- **Common:** UpdateNodegroupConfig (scaling), UpdateClusterVersion (Upgrade to the next
  minor), ListUpdates and DescribeUpdate (Updates, polled while one is in progress),
  ListInsights (Updates), ListAddons, DescribeAddon and DescribeAddonVersions (Add-ons),
  ListAccessEntries and ListAssociatedAccessPolicies (Access), ListFargateProfiles (Compute),
  DeleteCluster.
- **Left out:** creating clusters, node groups, add-ons, access entries and profiles (a stack does;
  the generic console has them); identity providers, encryption, EKS Anywhere, capabilities,
  certificate authorities, registration; Kubernetes objects (the kubeconfig and kubectl reach
  them).

### Workflows

- Connect: Overview's Connect panel: lines that point the AWS CLI at this instance's profile,
  write a kubeconfig of its own for the cluster (`--kubeconfig`, so `~/.kube/config` stays as
  it is) and run kubectl; copy.
- Settings: the page's header shows version and platform; Overview shows endpoint, OIDC issuer, access mode, subnets,
  security group, service CIDR, with copy buttons.
- Scale: Compute's node groups each with min, desired and max (checked together), Save makes
  an update; status, instance types, AMI, version (marked when behind the cluster's), health
  issues; Fargate profiles.
- Upgrade: Upgrade to the next minor, confirmed; Updates follows it until it settles.
- Add-ons: installed ones with their version and status, and the versions that fit the
  cluster's Kubernetes version, the default marked.
- Access: each access entry with its type, username, groups and associated policies.
- Insights: each with its status and reason, on Updates.

### Layouts

A. **Clusters, and a cluster's page with tabs (recommended).** Like ECS and RDS: a list and a
   page with tabs grouped as AWS's console groups them.

   ```
   EKS > Clusters > shop
   shop [ACTIVE] Kubernetes 1.36 · eks.4                [Upgrade to 1.37] [Delete]
   [Overview] [Compute] [Add-ons] [Access] [Updates]
   Connect                                                               ⧉
     export AWS_CONFIG_FILE=…/9297/config
     export AWS_SHARED_CREDENTIALS_FILE=…/9297/emulator_credentials
     aws eks update-kubeconfig --name shop --kubeconfig ~/.kube/emulator-ui-9297
     export KUBECONFIG=~/.kube/emulator-ui-9297
     kubectl get namespaces
   Endpoint https://127.0.0.1:37859 ⧉   OIDC issuer https://127.0.0.1:9297/id/… ⧉
   ```

B. **One page per node group.** Fewer tabs, more pages; node groups have few settings.

C. **A single page** with every section. Long, and Connect would sit among settings.

Size of A: 2 plain `.ts` files (map, connect) with tests, 8 pages and tabs, the client and
hooks.

### Decision

Layout A, Claude's call (delegated, 2026-12-19). No new term or rule. `@aws-sdk/client-eks`
was approved by Andrew on 2026-12-19, pinned to 3.1184.0.

## Build

Built 2026-12-19, layout A.

- `src/engine`: `@aws-sdk/client-eks` 3.1184.0 as a dev dependency (types only), the `EKS`
  namespace in `src/sdk.ts`.
- `api/eks/connect.ts`: the lines that connect kubectl (the instance's own AWS CLI profile from
  its run folder, or its endpoint and region for an external one; a kubeconfig of its own,
  `~/.kube/emulator-ui-<port>`), the next minor version, a node group behind its cluster, scaling
  checked. `map.ts`: clusters (region from the ARN), node groups, updates, add-ons and their
  versions for a Kubernetes version, insights. `client.ts`, `queries.ts`: the calls (every page,
  by `nextToken`) and hooks; whatever is creating or updating polls every 2 s.
- `features/eks/`: `clusters-page.tsx`, `cluster-page.tsx` (Upgrade to the next minor,
  Delete), `cluster-tabs.ts`, `overview-tab.tsx` (Connect with kubectl, settings with copy),
  `compute-tab.tsx` (node groups with scaling in place, Fargate profiles), `addons-tab.tsx`,
  `access-tab.tsx`, `updates-tab.tsx` (insights, then updates). Routes in `router.tsx`, the
  entry in `service-views.ts` (Containers, `ShipWheelIcon`).
- Tests: `test/eks.test.ts`. Smoke: a cluster and a node group made through the bridge's
  `call` (as a stack would leave them); the Connect lines; desired 2 to 3 saved; the
  ConfigUpdate on Updates.
- The smoke test's Kinesis step now accepts 4 to 6 shards after the reshard: how many it still
  reads depends on whether the parents were read to their ends yet.

Left for the next iteration: creating node groups, add-ons and access entries; updating an
add-on to another version; Kubernetes objects through the cluster's API (an engine method
would be needed to reach it).

## Iterations

None yet.
