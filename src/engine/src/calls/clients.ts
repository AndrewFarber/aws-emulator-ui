// One client per service and instance, built from the service's Smithy model
// (sdk-service.ts) on the AWS SDK's core: no per-service @aws-sdk/client-* package.
// It sends to the instance's own endpoint, as is: the SDK's endpoint rules,
// which real AWS needs, don't run. So S3 addresses a bucket by path (a bucket
// subdomain of an IP address can't resolve), and CloudFront KeyValueStore
// keeps the instance's host (its rules would put the store's account in
// front). Every call is signed with SigV4 under the model's signing name, never
// SigV4A, which the emulator answers with AccessDenied.

import { Agent } from "node:https"

import { getHostHeaderPlugin, resolveHostHeaderConfig } from "@aws-sdk/core/client"
import { AwsSdkSigV4Signer, resolveAwsSdkSigV4Config } from "@aws-sdk/core/httpAuthSchemes"
import {
  DefaultIdentityProviderConfig,
  getHttpAuthSchemePlugin,
  getHttpSigningPlugin,
} from "@smithy/core"
import { Sha256 } from "@smithy/core/checksum"
import { Client, NoOpLogger } from "@smithy/core/client"
import { getContentLengthPlugin, parseUrl } from "@smithy/core/protocols"
import { getRetryPlugin, resolveRetryConfig } from "@smithy/core/retry"
import { getSchemaSerdePlugin } from "@smithy/core/schema"
import { fromBase64, fromUtf8, toBase64, toUtf8 } from "@smithy/core/serde"
import { NodeHttpHandler, streamCollector } from "@smithy/node-http-handler"

import { EngineError } from "../errors.ts"
import type { Connection } from "../instances/run-folder.ts"
import type { SdkService } from "./sdk-service.ts"

/** The only way the engine signs: AWS Signature Version 4. */
const sigv4 = "aws.auth#sigv4"

/**
 * The SDK's bare client. Its type parameters describe a generated client's
 * inputs, outputs and settings, which a client built from a model doesn't have.
 */
// biome-ignore lint/suspicious/noExplicitAny: no generated types to name
type SdkClient = Client<any, any, any, any>

/** A client for one service on one instance. */
export class ServiceClient {
  readonly service: SdkService
  private readonly client: SdkClient

  constructor(service: SdkService, client: SdkClient) {
    this.service = service
    this.client = client
  }

  /** Sends one operation and returns its output, with the SDK's $metadata. */
  async send(operation: string, input: object): Promise<Record<string, unknown>> {
    const OperationCommand = this.service.command(operation)
    if (!OperationCommand) {
      throw new EngineError("notFound", `${this.service.sdkId} has no operation ${operation}`)
    }
    const command = new OperationCommand(input)
    return (await this.client.send(command as never)) as Record<string, unknown>
  }
}

/** One HTTPS agent per connection: it trusts the emulator's own CA. */
const agents = new WeakMap<Connection, Agent>()
/**
 * Clients per connection, then per region, then per service, so a restarted
 * emulator (a new connection) gets new ones.
 */
const clients = new WeakMap<Connection, Map<string, Map<SdkService, ServiceClient>>>()

/** The service's client for the connection, signing for region; made once. */
export function clientFor(
  connection: Connection,
  region: string,
  service: SdkService,
): ServiceClient {
  let byRegion = clients.get(connection)
  if (!byRegion) {
    byRegion = new Map()
    clients.set(connection, byRegion)
  }
  let byService = byRegion.get(region)
  if (!byService) {
    byService = new Map()
    byRegion.set(region, byService)
  }
  let client = byService.get(service)
  if (!client) {
    client = new ServiceClient(service, newClient(connection, region, service))
    byService.set(service, client)
  }
  return client
}

function agentFor(connection: Connection): Agent {
  let agent = agents.get(connection)
  if (!agent) {
    agent = new Agent({ ca: connection.ca, keepAlive: true })
    agents.set(connection, agent)
  }
  return agent
}

/**
 * The SDK's bare client, with the settings and the middleware a generated
 * client would add, minus what only real AWS needs (endpoint rules).
 */
function newClient(connection: Connection, region: string, service: SdkService): SdkClient {
  const settings = {
    region,
    credentials: {
      accessKeyId: connection.accessKeyId,
      secretAccessKey: connection.secretAccessKey,
      sessionToken: connection.sessionToken,
    },
    // The instance's endpoint, as is: no endpoint rules, no host prefixes.
    endpoint: async () => parseUrl(connection.endpoint),
    disableHostPrefix: true,
    serviceId: service.sdkId,
    signingName: service.signingName,
    protocol: service.protocol,
    protocolSettings: service.protocolSettings(),
    requestHandler: new NodeHttpHandler({
      httpsAgent: agentFor(connection),
      connectionTimeout: 5000,
    }),
    // One attempt: a local emulator that fails should say so at once.
    maxAttempts: 1,
    logger: new NoOpLogger(),
    // What the protocols and the signer use to encode, hash and read bodies.
    base64Decoder: fromBase64,
    base64Encoder: toBase64,
    utf8Decoder: fromUtf8,
    utf8Encoder: toUtf8,
    streamCollector,
    sha256: Sha256,
    urlParser: parseUrl,
    // S3 signs the path as it is sent; every other service escapes it again.
    signingEscapePath: service.signingName !== "s3",
    httpAuthSchemes: [
      {
        schemeId: sigv4,
        identityProvider: (config: DefaultIdentityProviderConfig) =>
          config.getIdentityProvider(sigv4),
        signer: new AwsSdkSigV4Signer(),
      },
    ],
    httpAuthSchemeProvider: () => [
      {
        schemeId: sigv4,
        signingProperties: { name: service.signingName, region },
        propertiesExtractor: (config: unknown, context: unknown) => ({
          signingProperties: { config, context },
        }),
      },
    ],
  }
  // Fills in what the middleware needs, such as a credentials provider.
  const config = resolveRetryConfig(
    resolveHostHeaderConfig(resolveAwsSdkSigV4Config(settings as never)),
  )
  // The client makes the protocol from the protocol settings.
  const client: SdkClient = new Client(config as never)
  // Writes the input and reads the output through the protocol.
  client.middlewareStack.use(getSchemaSerdePlugin(config as never))
  // Retries are off (maxAttempts), but the signer places itself after them.
  client.middlewareStack.use(getRetryPlugin(config as never))
  client.middlewareStack.use(getContentLengthPlugin(config as never))
  client.middlewareStack.use(getHostHeaderPlugin(config as never))
  // Picks SigV4 with the credentials, then signs.
  client.middlewareStack.use(
    getHttpAuthSchemePlugin(config as never, {
      httpAuthSchemeParametersProvider: async () => ({}) as never,
      identityProviderConfigProvider: async (resolved: { credentials: unknown }) =>
        new DefaultIdentityProviderConfig({ [sigv4]: resolved.credentials as never }),
    }),
  )
  client.middlewareStack.use(getHttpSigningPlugin(config as never))
  return client
}
