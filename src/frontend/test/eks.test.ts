// EKS: connecting kubectl, versions and scaling, and outputs in the console's shapes.

import assert from "node:assert/strict"
import { test } from "node:test"

import { behind, connectLines, nextMinor, scalingProblem } from "../src/api/eks/connect.ts"
import { addonVersions, cluster } from "../src/api/eks/map.ts"
import { eksSearch } from "../src/features/eks/cluster-tabs.ts"

test("the connect lines use the instance's own profile and a kubeconfig of their own", () => {
  const lines = connectLines({
    cluster: "shop",
    region: "eu-west-1",
    endpoint: "https://127.0.0.1:9297",
    port: "9297",
    runDir: "/home/me/.aws/emulator/9297",
  })
  assert.equal(
    lines,
    [
      "export AWS_CONFIG_FILE=/home/me/.aws/emulator/9297/config",
      "export AWS_SHARED_CREDENTIALS_FILE=/home/me/.aws/emulator/9297/emulator_credentials",
      "export AWS_CA_BUNDLE=/home/me/.aws/emulator/9297/ca.pem",
      "export AWS_REGION=eu-west-1",
      "aws eks update-kubeconfig --name shop --kubeconfig ~/.kube/emulator-ui-9297",
      "export KUBECONFIG=~/.kube/emulator-ui-9297",
      "kubectl get namespaces",
    ].join("\n"),
  )
  assert.match(
    connectLines({
      cluster: "shop",
      region: "us-east-1",
      endpoint: "https://127.0.0.1:9297",
      port: "9297",
      runDir: "/home/my name/.aws/emulator/9297",
    }),
    /^export AWS_CONFIG_FILE='\/home\/my name\/\.aws\/emulator\/9297\/config'$/m,
  )
  // An external instance: no run folder here, so the endpoint and region instead.
  assert.match(
    connectLines({
      cluster: "shop",
      region: "eu-west-1",
      endpoint: "https://127.0.0.1:4566",
      port: "4566",
    }),
    /^export AWS_ENDPOINT_URL=https:\/\/127\.0\.0\.1:4566\nexport AWS_REGION=eu-west-1\n/,
  )
})

test("an upgrade goes to the next minor only; a node group can be behind", () => {
  assert.equal(nextMinor("1.36"), "1.37")
  assert.equal(nextMinor("1.9"), "1.10")
  assert.equal(nextMinor("latest"), undefined)
  assert.equal(behind("1.36", "1.37"), true)
  assert.equal(behind("1.37", "1.37"), false)
  assert.equal(behind(undefined, "1.37"), false)
})

test("scaling keeps min ≤ desired ≤ max", () => {
  assert.equal(scalingProblem(1, 2, 3), undefined)
  assert.equal(scalingProblem(0, 0, 1), undefined)
  assert.equal(scalingProblem(4, 3, 5), "The minimum can't be above the desired size.")
  assert.equal(scalingProblem(1, 4, 3), "The desired size can't be above the maximum.")
  assert.equal(scalingProblem(0, 0, 0), "The maximum is at least 1.")
  assert.equal(scalingProblem(1.5, 2, 3), "Sizes are whole numbers, 0 or more.")
})

test("a cluster reads its region from its ARN, and its endpoint and network", () => {
  const c = cluster({
    name: "shop",
    arn: "arn:aws:eks:eu-west-1:000000000000:cluster/shop",
    status: "ACTIVE",
    version: "1.36",
    endpoint: "https://127.0.0.1:37859",
    identity: { oidc: { issuer: "https://127.0.0.1:9297/id/ABC" } },
    resourcesVpcConfig: { subnetIds: ["subnet-1"], endpointPublicAccess: true },
  })
  assert.equal(c.region, "eu-west-1")
  assert.equal(c.oidcIssuer, "https://127.0.0.1:9297/id/ABC")
  assert.deepEqual(c.subnets, ["subnet-1"])
})

test("an add-on's versions are those for the cluster's version, the default marked", () => {
  const v = addonVersions(
    {
      addonName: "vpc-cni",
      addonVersions: [
        {
          addonVersion: "v1.25.0",
          compatibilities: [{ clusterVersion: "1.36", defaultVersion: true }],
        },
        {
          addonVersion: "v1.24.0",
          compatibilities: [{ clusterVersion: "1.36", defaultVersion: false }],
        },
        {
          addonVersion: "v1.20.0",
          compatibilities: [{ clusterVersion: "1.30", defaultVersion: true }],
        },
      ],
    },
    "1.36",
  )
  assert.deepEqual(v.versions, [
    { version: "v1.25.0", isDefault: true },
    { version: "v1.24.0", isDefault: false },
  ])
  assert.deepEqual(eksSearch({ tab: "compute" }), { tab: "compute" })
  assert.deepEqual(eksSearch({ tab: "overview" }), {})
})
