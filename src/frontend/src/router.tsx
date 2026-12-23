import { createRootRoute, createRoute, createRouter, redirect } from "@tanstack/react-router"

import { App } from "@/App"
import { CertificatePage } from "@/features/acm/certificate-page"
import { CertificatesPage } from "@/features/acm/certificates-page"
import { ActiveServicesPage } from "@/features/active/active-services-page"
import { ApiPage } from "@/features/apigateway/api-page"
import { ApisPage } from "@/features/apigateway/apis-page"
import { ApiKeysPage } from "@/features/apigateway-rest/api-keys-page"
import { RestApiPage } from "@/features/apigateway-rest/rest-api-page"
import { restApiSearch } from "@/features/apigateway-rest/rest-api-tabs"
import { RestApisPage } from "@/features/apigateway-rest/rest-apis-page"
import { CatalogPage } from "@/features/catalog/catalog-page"
import { ServicePage } from "@/features/catalog/service-page"
import { DeployPage } from "@/features/cloudformation/deploy-page"
import { StackPage } from "@/features/cloudformation/stack-page"
import { StacksPage } from "@/features/cloudformation/stacks-page"
import { DistributionPage } from "@/features/cloudfront/distribution-page"
import { DistributionsPage } from "@/features/cloudfront/distributions-page"
import { CloudFrontFunctionPage } from "@/features/cloudfront-functions/function-page"
import { CloudFrontFunctionsPage } from "@/features/cloudfront-functions/functions-page"
import { KeyValueStorePage } from "@/features/cloudfront-functions/key-value-store-page"
import { KeyValueStoresPage } from "@/features/cloudfront-functions/key-value-stores-page"
import { EventHistoryPage } from "@/features/cloudtrail/event-history-page"
import { TrailPage } from "@/features/cloudtrail/trail-page"
import { TrailsPage } from "@/features/cloudtrail/trails-page"
import { AlarmPage } from "@/features/cloudwatch/alarm-page"
import { AlarmsPage } from "@/features/cloudwatch/alarms-page"
import { MetricsPage } from "@/features/cloudwatch/metrics-page"
import { LogGroupPage } from "@/features/cloudwatchlogs/log-group-page"
import { LogGroupsPage } from "@/features/cloudwatchlogs/log-groups-page"
import { UserPoolPage } from "@/features/cognito/user-pool-page"
import { UserPoolsPage } from "@/features/cognito/user-pools-page"
import { GenericConsolePage } from "@/features/console/generic-console"
import { PartiqlPage } from "@/features/dynamodb/partiql-page"
import { TablePage } from "@/features/dynamodb/table-page"
import { tableSearch } from "@/features/dynamodb/table-tabs"
import { TablesPage } from "@/features/dynamodb/tables-page"
import { RepositoriesPage } from "@/features/ecr/repositories-page"
import { RepositoryPage } from "@/features/ecr/repository-page"
import { ClusterPage } from "@/features/ecs/cluster-page"
import { clusterSearch } from "@/features/ecs/cluster-tabs"
import { ClustersPage } from "@/features/ecs/clusters-page"
import { definitionsSearch } from "@/features/ecs/run"
import { TaskDefinitionsPage } from "@/features/ecs/task-definitions-page"
import { TaskPage } from "@/features/ecs/task-page"
import { EksClusterPage } from "@/features/eks/cluster-page"
import { eksSearch } from "@/features/eks/cluster-tabs"
import { EksClustersPage } from "@/features/eks/clusters-page"
import { lbSearch } from "@/features/elb/lb-tabs"
import { LoadBalancerPage } from "@/features/elb/load-balancer-page"
import { LoadBalancersPage } from "@/features/elb/load-balancers-page"
import { TargetGroupsPage } from "@/features/elb/target-groups-page"
import { BusPage } from "@/features/eventbridge/bus-page"
import { BusesPage } from "@/features/eventbridge/buses-page"
import { PoliciesPage } from "@/features/iam/policies-page"
import { PolicyPage } from "@/features/iam/policy-page"
import { RolePage } from "@/features/iam/role-page"
import { RolesPage } from "@/features/iam/roles-page"
import { UserPage } from "@/features/iam/user-page"
import { UsersPage } from "@/features/iam/users-page"
import { InboxPage } from "@/features/inbox/inbox-page"
import { InstancesPage } from "@/features/instances/instances-page"
import { StreamPage } from "@/features/kinesis/stream-page"
import { streamSearch } from "@/features/kinesis/stream-tabs"
import { StreamsPage } from "@/features/kinesis/streams-page"
import { CryptoPage } from "@/features/kms/crypto-page"
import { KeyPage } from "@/features/kms/key-page"
import { KeysPage } from "@/features/kms/keys-page"
import { FunctionPage } from "@/features/lambda/function-page"
import { FunctionsPage } from "@/features/lambda/functions-page"
import { DatabasePage } from "@/features/rds/database-page"
import { DatabasesPage } from "@/features/rds/databases-page"
import { HostedZonePage } from "@/features/route53/hosted-zone-page"
import { HostedZonesPage } from "@/features/route53/hosted-zones-page"
import { BucketsPage } from "@/features/s3/buckets-page"
import { ObjectsPage } from "@/features/s3/objects-page"
import { SettingsPage } from "@/features/s3/settings/settings-page"
import { GroupsPage } from "@/features/scheduler/groups-page"
import { SchedulePage } from "@/features/scheduler/schedule-page"
import { SchedulesPage } from "@/features/scheduler/schedules-page"
import { SecretPage } from "@/features/secretsmanager/secret-page"
import { SecretsPage } from "@/features/secretsmanager/secrets-page"
import { enabledServices } from "@/features/services/enabled-services"
import { ServicesPage } from "@/features/services/services-page"
import { ConfigurationSetsPage } from "@/features/ses/configuration-sets-page"
import { IdentitiesPage } from "@/features/ses/identities-page"
import { EmailIdentityPage } from "@/features/ses/identity-page"
import { SentPage } from "@/features/ses/sent-page"
import { TemplatesPage } from "@/features/ses/templates-page"
import { SubscriptionsPage } from "@/features/sns/subscriptions-page"
import { TopicPage } from "@/features/sns/topic-page"
import { TopicsPage } from "@/features/sns/topics-page"
import { QueuePage } from "@/features/sqs/queue-page"
import { queueSearch } from "@/features/sqs/queue-tabs"
import { QueuesPage } from "@/features/sqs/queues-page"
import { ParametersPage } from "@/features/ssm/parameters-page"
import { ExecutionPage } from "@/features/stepfunctions/execution-page"
import { StateMachinePage } from "@/features/stepfunctions/state-machine-page"
import { StateMachinesPage } from "@/features/stepfunctions/state-machines-page"
import { executionSearch, machineSearch } from "@/features/stepfunctions/tabs"
import { IdentityPage } from "@/features/sts/identity-page"
import { SecurityGroupPage } from "@/features/vpc/security-group-page"
import { SecurityGroupsPage } from "@/features/vpc/security-groups-page"
import { VpcPage } from "@/features/vpc/vpc-page"
import { VpcsPage } from "@/features/vpc/vpcs-page"
import { IpSetsPage } from "@/features/waf/ip-sets-page"
import { WebAclPage } from "@/features/waf/web-acl-page"
import { WebAclsPage } from "@/features/waf/web-acls-page"
import { tracesSearch } from "@/features/xray/filters"
import { GroupsPage as XRayGroupsPage } from "@/features/xray/groups-page"
import { SamplingRulesPage } from "@/features/xray/sampling-rules-page"
import { TracePage } from "@/features/xray/trace-page"
import { TracesPage } from "@/features/xray/traces-page"

// Code-based routes: the instances, the services to choose from, the catalog
// (what each service covers, with a call to any operation and its generic
// console), then each custom console. Add one here, under features/, and to
// features/service-views.ts.

const rootRoute = createRootRoute({
  component: App,
  notFoundComponent: () => <p className="text-muted-foreground">Nothing here.</p>,
})

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: () => {
    // With nothing enabled yet, start where the person picks services.
    const to = enabledServices().length === 0 ? "/services" : "/catalog"
    throw redirect({ to, replace: true })
  },
})

const servicesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/services",
  component: ServicesPage,
})

const activeServicesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/active",
  component: ActiveServicesPage,
})

const inboxRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/inbox",
  component: InboxPage,
})

const instancesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/instances",
  component: InstancesPage,
})

const bucketsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/s3",
  component: BucketsPage,
})

/**
 * A bucket's objects, optionally under a prefix ("folder"); the object open in
 * the panel (and which version of it); and whether versions are listed.
 */
export type ObjectsSearch = { prefix?: string; key?: string; version?: string; versions?: true }

/** A search parameter that is a non-empty string, or undefined. */
function text(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined
}

const objectsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/s3/$bucket",
  // Anything but a non-empty string means the bucket root, no object, the latest version.
  validateSearch: (search: Record<string, unknown>): ObjectsSearch => {
    const prefix = text(search.prefix)
    const key = text(search.key)
    const version = key ? text(search.version) : undefined
    const versions = search.versions === true || search.versions === "true"
    return {
      ...(prefix ? { prefix } : {}),
      ...(key ? { key } : {}),
      ...(version ? { version } : {}),
      ...(versions ? { versions: true as const } : {}),
    }
  },
  component: ObjectsPage,
})

/** The setting shown on a bucket's settings page; the first one when unset. */
export type SettingsSearch = { setting?: string }

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/s3/$bucket/settings",
  validateSearch: (search: Record<string, unknown>): SettingsSearch => {
    const setting = text(search.setting)
    return setting ? { setting } : {}
  },
  component: SettingsPage,
})

const queuesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/sqs",
  component: QueuesPage,
})

/** A queue's page: its tab (?tab=settings), Messages when unset or unknown. */
const queueRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/sqs/$queue",
  validateSearch: queueSearch,
  component: QueuePage,
})

const topicsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/sns/topics",
  component: TopicsPage,
})

const topicRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/sns/topics/$topic",
  component: TopicPage,
})

const snsSubscriptionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/sns/subscriptions",
  component: SubscriptionsPage,
})

/** The Secrets page's search, and whether it hides secrets scheduled for deletion. */
export type SecretsSearch = { q?: string; scheduled?: "hide" }

const secretsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/secretsmanager",
  // Anything else means no search, and every secret shown.
  validateSearch: (search: Record<string, unknown>): SecretsSearch => {
    const q = text(search.q)
    return {
      ...(q ? { q } : {}),
      ...(search.scheduled === "hide" ? { scheduled: "hide" as const } : {}),
    }
  },
  component: SecretsPage,
})

const secretRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/secretsmanager/$secret",
  component: SecretPage,
})

/**
 * The path open in the list ("/app/dev/"; the root when unset), and the
 * parameter open beside it, by its full name, if one is.
 */
export type ParametersSearch = { path?: string; name?: string }

const parametersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/ssm",
  // Anything but a non-empty string means the root and no parameter.
  validateSearch: (search: Record<string, unknown>): ParametersSearch => {
    const path = text(search.path)
    const name = text(search.name)
    return { ...(path ? { path } : {}), ...(name ? { name } : {}) }
  },
  component: ParametersPage,
})

const keysRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/kms/keys",
  component: KeysPage,
})

const keyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/kms/keys/$key",
  component: KeyPage,
})

const kmsCryptoRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/kms/crypto",
  component: CryptoPage,
})

const busesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/eventbridge",
  component: BusesPage,
})

const busRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/eventbridge/$bus",
  component: BusPage,
})

const logGroupsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/cloudwatchlogs",
  component: LogGroupsPage,
})

const logGroupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/cloudwatchlogs/$group",
  component: LogGroupPage,
})

const tracesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/xray/traces",
  // The filter expression applied, the group, and when the list starts (?since=).
  validateSearch: tracesSearch,
  component: TracesPage,
})

// Groups and sampling rules sit beside traces, so each is current on its own in the left panel.
const xrayGroupsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/xray/groups",
  component: XRayGroupsPage,
})

const samplingRulesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/xray/sampling-rules",
  component: SamplingRulesPage,
})

const traceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/xray/traces/$trace",
  component: TracePage,
})

const alarmsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/cloudwatch/alarms",
  component: AlarmsPage,
})

const alarmRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/cloudwatch/alarms/$alarm",
  component: AlarmPage,
})

const metricsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/cloudwatch/metrics",
  component: MetricsPage,
})

const hostedZonesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/route53",
  component: HostedZonesPage,
})

const hostedZoneRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/route53/$zone",
  component: HostedZonePage,
})

const iamUsersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/iam/users",
  component: UsersPage,
})

const iamUserRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/iam/users/$user",
  component: UserPage,
})

const iamRolesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/iam/roles",
  component: RolesPage,
})

const iamRoleRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/iam/roles/$role",
  component: RolePage,
})

const iamPoliciesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/iam/policies",
  component: PoliciesPage,
})

const iamPolicyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/iam/policies/$policy",
  component: PolicyPage,
})

const stsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/sts",
  // A role to pick at once (?role=<ARN>), when IAM's role page opens this one.
  validateSearch: (search: Record<string, unknown>): { role?: string } => {
    const role = text(search.role)
    return role ? { role } : {}
  },
  component: IdentityPage,
})

const userPoolsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/cognito",
  component: UserPoolsPage,
})

const userPoolRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/cognito/$pool",
  component: UserPoolPage,
})

const sesIdentitiesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/ses/identities",
  component: IdentitiesPage,
})

const sesIdentityRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/ses/identities/$identity",
  component: EmailIdentityPage,
})

const sesSentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/ses/sent",
  component: SentPage,
})

const sesTemplatesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/ses/templates",
  component: TemplatesPage,
})

const sesConfigurationSetsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/ses/configuration-sets",
  component: ConfigurationSetsPage,
})

const ecrRepositoriesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/ecr",
  component: RepositoriesPage,
})

const ecrRepositoryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/ecr/$repository",
  component: RepositoryPage,
})

/** The event open beside the event history, by its event ID, if one is. */
export type CloudTrailEventsSearch = { event?: string }

const cloudTrailEventsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/cloudtrail/events",
  validateSearch: (search: Record<string, unknown>): CloudTrailEventsSearch => {
    const event = text(search.event)
    return event ? { event } : {}
  },
  component: EventHistoryPage,
})

const cloudTrailTrailsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/cloudtrail/trails",
  component: TrailsPage,
})

const cloudTrailTrailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/cloudtrail/trails/$trail",
  component: TrailPage,
})

const lambdaFunctionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/lambda",
  component: FunctionsPage,
})

const lambdaFunctionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/lambda/$fn",
  component: FunctionPage,
})

const apisRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/apigateway",
  component: ApisPage,
})

const apiRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/apigateway/$api",
  component: ApiPage,
})

const acmCertificatesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/acm",
  component: CertificatesPage,
})

const acmCertificateRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/acm/$certificate",
  component: CertificatePage,
})

const wafAclsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/waf/acls",
  component: WebAclsPage,
})

const wafAclRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/waf/acls/$acl",
  component: WebAclPage,
})

const wafIpSetsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/waf/ipsets",
  component: IpSetsPage,
})

const distributionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/cloudfront/distributions",
  component: DistributionsPage,
})

const distributionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/cloudfront/distributions/$distribution",
  component: DistributionPage,
})

const cfFunctionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/cloudfront/functions",
  component: CloudFrontFunctionsPage,
})

const cfFunctionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/cloudfront/functions/$name",
  component: CloudFrontFunctionPage,
})

const kvsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/cloudfront/kvs",
  component: KeyValueStoresPage,
})

const kvStoreRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/cloudfront/kvs/$store",
  component: KeyValueStorePage,
})

const rdsDatabasesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/rds/databases",
  component: DatabasesPage,
})

const rdsDatabaseRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/rds/databases/$db",
  component: DatabasePage,
})

const dynamodbTablesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/dynamodb/tables",
  component: TablesPage,
})

/** A table's page: its tab (?tab=settings), and an index to read (?index=byStatus). */
const dynamodbTableRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/dynamodb/tables/$table",
  validateSearch: tableSearch,
  component: TablePage,
})

const dynamodbPartiqlRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/dynamodb/partiql",
  component: PartiqlPage,
})

const stateMachinesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/stepfunctions/state-machines",
  component: StateMachinesPage,
})

/** A state machine's page: its tab (?tab=definition), Executions when unset. */
const stateMachineRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/stepfunctions/state-machines/$machine",
  validateSearch: machineSearch,
  component: StateMachinePage,
})

/** An execution's page, by its name under its state machine: its tab, Steps when unset. */
const executionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/stepfunctions/state-machines/$machine/executions/$execution",
  validateSearch: executionSearch,
  component: ExecutionPage,
})

const streamsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/kinesis/streams",
  component: StreamsPage,
})

/** A stream's page: its tab (?tab=shards), the data viewer when unset. */
const streamRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/kinesis/streams/$stream",
  validateSearch: streamSearch,
  component: StreamPage,
})

const ecsClustersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/ecs/clusters",
  component: ClustersPage,
})

/** A cluster's page: its tab (?tab=tasks), Services when unset. */
const ecsClusterRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/ecs/clusters/$cluster",
  validateSearch: clusterSearch,
  component: ClusterPage,
})

const ecsTaskRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/ecs/clusters/$cluster/tasks/$task",
  component: TaskPage,
})

/** Task definitions: a family (?family=web) and one of its revisions (?revision=web:3). */
const ecsTaskDefinitionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/ecs/task-definitions",
  validateSearch: definitionsSearch,
  component: TaskDefinitionsPage,
})

const restApisRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/apigateway-rest/apis",
  component: RestApisPage,
})

/** A REST API's page: its tab (?tab=stages), Resources when unset. */
const restApiRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/apigateway-rest/apis/$api",
  validateSearch: restApiSearch,
  component: RestApiPage,
})

const restApiKeysRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/apigateway-rest/keys",
  component: ApiKeysPage,
})

const loadBalancersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/elb/load-balancers",
  component: LoadBalancersPage,
})

/** A load balancer's page: its tab (?tab=tester), Listeners and rules when unset. */
const loadBalancerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/elb/load-balancers/$lb",
  validateSearch: lbSearch,
  component: LoadBalancerPage,
})

const targetGroupsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/elb/target-groups",
  component: TargetGroupsPage,
})

const eksClustersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/eks/clusters",
  component: EksClustersPage,
})

/** An EKS cluster's page: its tab (?tab=compute), Overview when unset. */
const eksClusterRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/eks/clusters/$cluster",
  validateSearch: eksSearch,
  component: EksClusterPage,
})

const schedulesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/scheduler/schedules",
  component: SchedulesPage,
})

/** A schedule's page, by its group and name. */
const scheduleRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/scheduler/schedules/$group/$schedule",
  component: SchedulePage,
})

const scheduleGroupsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/scheduler/groups",
  component: GroupsPage,
})

const vpcsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/vpc/vpcs",
  component: VpcsPage,
})

const vpcRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/vpc/vpcs/$vpc",
  component: VpcPage,
})

const securityGroupsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/vpc/security-groups",
  component: SecurityGroupsPage,
})

const securityGroupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/vpc/security-groups/$group",
  component: SecurityGroupPage,
})

const stacksRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/cloudformation/stacks",
  component: StacksPage,
})

const stackRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/cloudformation/stacks/$stack",
  component: StackPage,
})

const consoleRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/catalog/$service/console",
  component: GenericConsolePage,
})

const deployRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/cloudformation/deploy",
  component: DeployPage,
})

const catalogRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/catalog",
  component: CatalogPage,
})

/** The operation shown on a service's page, if one is chosen. */
export type ServiceSearch = { operation?: string }

const serviceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/catalog/$service",
  validateSearch: (search: Record<string, unknown>): ServiceSearch => {
    const operation = text(search.operation)
    return operation ? { operation } : {}
  },
  component: ServicePage,
})

const routeTree = rootRoute.addChildren([
  indexRoute,
  instancesRoute,
  servicesRoute,
  activeServicesRoute,
  catalogRoute,
  inboxRoute,
  serviceRoute,
  bucketsRoute,
  objectsRoute,
  settingsRoute,
  queuesRoute,
  queueRoute,
  topicsRoute,
  topicRoute,
  snsSubscriptionsRoute,
  secretsRoute,
  secretRoute,
  parametersRoute,
  keysRoute,
  keyRoute,
  kmsCryptoRoute,
  busesRoute,
  busRoute,
  logGroupsRoute,
  logGroupRoute,
  tracesRoute,
  traceRoute,
  xrayGroupsRoute,
  samplingRulesRoute,
  alarmsRoute,
  alarmRoute,
  metricsRoute,
  hostedZonesRoute,
  hostedZoneRoute,
  iamUsersRoute,
  iamUserRoute,
  iamRolesRoute,
  iamRoleRoute,
  iamPoliciesRoute,
  iamPolicyRoute,
  stsRoute,
  userPoolsRoute,
  userPoolRoute,
  sesIdentitiesRoute,
  sesIdentityRoute,
  sesSentRoute,
  sesTemplatesRoute,
  sesConfigurationSetsRoute,
  ecrRepositoriesRoute,
  ecrRepositoryRoute,
  cloudTrailEventsRoute,
  cloudTrailTrailsRoute,
  cloudTrailTrailRoute,
  lambdaFunctionsRoute,
  lambdaFunctionRoute,
  apisRoute,
  apiRoute,
  acmCertificatesRoute,
  acmCertificateRoute,
  wafAclsRoute,
  wafAclRoute,
  wafIpSetsRoute,
  distributionsRoute,
  distributionRoute,
  cfFunctionsRoute,
  cfFunctionRoute,
  kvsRoute,
  kvStoreRoute,
  rdsDatabasesRoute,
  rdsDatabaseRoute,
  dynamodbTablesRoute,
  dynamodbTableRoute,
  dynamodbPartiqlRoute,
  stateMachinesRoute,
  stateMachineRoute,
  executionRoute,
  streamsRoute,
  streamRoute,
  ecsClustersRoute,
  ecsClusterRoute,
  ecsTaskRoute,
  ecsTaskDefinitionsRoute,
  restApisRoute,
  restApiRoute,
  restApiKeysRoute,
  loadBalancersRoute,
  loadBalancerRoute,
  targetGroupsRoute,
  eksClustersRoute,
  eksClusterRoute,
  schedulesRoute,
  scheduleRoute,
  scheduleGroupsRoute,
  vpcsRoute,
  vpcRoute,
  securityGroupsRoute,
  securityGroupRoute,
  stacksRoute,
  stackRoute,
  deployRoute,
  consoleRoute,
])

export const router = createRouter({ routeTree })

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}
