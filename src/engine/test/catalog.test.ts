// The catalog: Smithy models, the extractor, and the store.

import assert from "node:assert/strict"
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { describe, test } from "node:test"
import { fileURLToPath } from "node:url"
import { gunzipSync } from "node:zlib"
import { extract, serviceFolders, sourcePaths } from "../extract/extract.ts"
import {
  cloudFormationState,
  dispatchedTypes,
  dispatchFiles,
  typeConstantsUnder,
} from "../extract/resource-types.ts"
import { writeCatalog } from "../extract/write.ts"
import { categories, otherCategory, serviceCategories } from "../src/catalog/categories.ts"
import { plainText } from "../src/catalog/docs.ts"
import { loadService, mergeDocuments, type SmithyDocument } from "../src/catalog/smithy.ts"
import { CatalogStore, compareVersions } from "../src/catalog/store.ts"
import { EngineError } from "../src/errors.ts"
import { findBinary, readVersion } from "../src/instances/binary.ts"
import { tempDir } from "./fixtures/helpers.ts"

const testdata = fileURLToPath(new URL("./testdata/", import.meta.url))
const catalogsDir = fileURLToPath(new URL("../catalogs/", import.meta.url))

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T
}

function smithyFixture() {
  const document = mergeDocuments([
    readJson<SmithyDocument>(join(testdata, "smithy", "model.json")),
    readJson<SmithyDocument>(join(testdata, "smithy", "additions.json")),
  ])
  return loadService(document)
}

const extractSource = join(testdata, "extract", "source")
const thingFolder = "service-com-amazonaws-thing-thing"

function extractFixture(source = extractSource) {
  return extract({ release: "9.9.9", commit: "abc123", source })
}

/** A copy of the fixture source's services, to change. */
function copySource(): string {
  const source = tempDir()
  copyTree(join(extractSource, "services"), join(source, "services"))
  return source
}

describe("documentation", () => {
  test("HTML becomes plain text with paragraphs and list items", () => {
    const cases: [string, string][] = [
      ["<p>One <code>thing</code>.</p><p>Two &amp; three.</p>", "One thing.\n\nTwo & three."],
      [
        "<p>Related:</p><ul><li><p>GetBucketCors</p></li><li>DeleteBucketCors</li></ul>",
        "Related:\n- GetBucketCors\n- DeleteBucketCors",
      ],
      [
        "<p>Errors:</p><ul><li><ul><li>Code: A</li><li>Cause: B</li></ul></li></ul>",
        "Errors:\n- Code: A\n- Cause: B",
      ],
      ["", ""],
    ]
    for (const [html, want] of cases) {
      assert.equal(plainText(html), want)
    }
  })
})

describe("Smithy models", () => {
  test("the service: its ID, name, version, docs and every operation", () => {
    const service = smithyFixture()
    assert.equal(service.id, "thingstore")
    assert.equal(service.name, "Example Thing Store")
    assert.equal(service.apiVersion, "2024-01-01")
    assert.equal(service.docs, "Stores things.")
    // Including the resource's, its lifecycle ones too, sorted.
    assert.deepEqual(
      service.operations.map((o) => o.name),
      ["GetFolder", "ListThings", "PutThing"],
    )
  })

  test("an operation: input, no Unit output, errors, docs, pagination with defaults", () => {
    const service = smithyFixture()
    const put = service.operations.find((o) => o.name === "PutThing")
    assert.equal(put?.input, "example.storage#PutThingInput")
    assert.equal(put?.output, undefined)
    assert.deepEqual(put?.errors, ["example.storage#NoSuchFolder"])
    assert.equal(put?.docs, "Puts one thing.\n- Fast.\n- Safe.")
    const list = service.operations.find((o) => o.name === "ListThings")
    assert.deepEqual(list?.pagination, {
      inputToken: "Next",
      outputToken: "Next",
      items: "Things",
      pageSize: "Limit",
    })
  })

  test("model resources come with their identifiers and lifecycle operations", () => {
    assert.deepEqual(smithyFixture().resources, [
      { name: "Folder", identifiers: {}, read: "GetFolder", operations: ["ListThings"] },
    ])
  })

  test("members keep their order and location", () => {
    const input = smithyFixture().shapes.get("example.storage#PutThingInput")
    assert.deepEqual(input?.members, [
      { name: "Zone", shape: "example.storage#Zone", required: true, location: "uri" },
      { name: "Again", shape: "smithy.api#String", location: "header", wireName: "If-Again" },
      { name: "Mode", shape: "example.storage#Mode", location: "query", wireName: "mode" },
      { name: "Thing", shape: "example.storage#Thing", location: "payload" },
    ])
  })

  test("shape types, enum values, map keys and constraints", () => {
    const shapes = smithyFixture().shapes
    const types: [string, string][] = [
      ["example.storage#Things", "list"],
      ["example.storage#Labels", "map"],
      ["example.storage#Filter", "union"],
      ["example.storage#Zone", "enum"],
      ["example.storage#Mode", "enum"],
      ["example.storage#Name", "string"],
      ["smithy.api#String", "string"],
      ["smithy.api#PrimitiveInteger", "integer"],
      ["smithy.api#Unit", "structure"],
    ]
    for (const [id, type] of types) {
      assert.equal(shapes.get(id)?.type, type, id)
    }
    assert.deepEqual(shapes.get("example.storage#Zone")?.enum, ["north", "south"])
    const labels = shapes.get("example.storage#Labels")
    assert.equal(labels?.key, "smithy.api#String")
    assert.equal(labels?.element, "smithy.api#String")
    assert.deepEqual(shapes.get("example.storage#Name")?.constraints, {
      minLength: 1,
      maxLength: 63,
      pattern: "^[a-z]+$",
    })
  })

  test("a recursive shape loads", () => {
    const shapes = smithyFixture().shapes
    assert.equal(shapes.get("example.storage#Parts")?.element, "example.storage#Thing")
    assert.equal(shapes.get("example.storage#Thing")?.members?.length, 4)
  })

  test("an addition replaces a shape, but an empty structure is only a stub", () => {
    const shapes = smithyFixture().shapes
    assert.deepEqual(shapes.get("example.storage#Mode")?.enum, ["fast", "slow", "paused"])
    assert.equal(shapes.get("example.storage#Thing")?.members?.length, 4)
  })

  test("every shape a shape reaches is there", () => {
    const shapes = smithyFixture().shapes
    for (const shape of shapes.values()) {
      const reached = [shape.element, shape.key, ...(shape.members ?? []).map((m) => m.shape)]
      for (const id of reached) {
        if (id !== undefined) {
          assert.ok(shapes.has(id), `${shape.id} reaches ${id}, which isn't loaded`)
        }
      }
    }
  })

  test("refuses another Smithy version, no service, and shapes outside the model", () => {
    const documents: Record<string, unknown> = {
      "not Smithy 2": { smithy: "1.0", shapes: {} },
      "no service": { smithy: "2.0", shapes: {} },
      "missing target": {
        smithy: "2.0",
        shapes: {
          "a#S": { type: "service", operations: [{ target: "a#Op" }] },
          "a#Op": { type: "operation", input: { target: "a#Missing" } },
        },
      },
      "outside the model": {
        smithy: "2.0",
        shapes: { "a#S": { type: "service", operations: [{ target: "b#Elsewhere" }] } },
      },
    }
    for (const [name, document] of Object.entries(documents)) {
      assert.throws(() => loadService(document as SmithyDocument), Error, name)
    }
  })
})

describe("extractor", () => {
  test("stubs and unwired operations are not implemented; the rest are; docs is the first paragraph", () => {
    const { catalog } = extractFixture()
    assert.equal(catalog.release, "9.9.9")
    assert.equal(catalog.source, "abc123")
    assert.deepEqual(catalog.services, [
      // HasIssue's handler isn't a stub, so it's implemented.
      {
        service: "thing",
        name: "Thing",
        docs: "Thing keeps things & more.",
        operations: 5,
        notImplemented: ["Missing", "Skipped", "Stubbed"],
      },
    ])
  })

  test("services are the service-com-amazonaws-* folders with a Smithy model", () => {
    // common/ is shared code; CloudFormation's folder here has no smithy-model/.
    assert.deepEqual(serviceFolders(extractSource), [thingFolder])
  })

  test("every other JSON file beside the model is merged into it", () => {
    const source = copySource()
    const modelDir = join(source, "services", thingFolder, "smithy-model")
    writeFileSync(
      join(modelDir, "access-denial.json"),
      JSON.stringify({ smithy: "2.0", shapes: { "example.thing#Extra": { type: "string" } } }),
    )
    const { models } = extractFixture(source)
    assert.ok(
      models.get("thing")?.shapes["example.thing#Extra"],
      "the second additions file is merged",
    )
  })

  test("refuses a handler for an operation the model lacks", () => {
    const source = copySource()
    writeFileSync(
      join(source, "services", thingFolder, "src", "ops", "ghost.rs"),
      "//! @op Ghost\n//! Does nothing.\n",
    )
    assert.throws(() => extractFixture(source), /service-com-amazonaws-thing-thing: .*Ghost/)
  })

  test("refuses two folders whose models have one service ID", () => {
    const source = copySource()
    copyTree(
      join(source, "services", thingFolder),
      join(source, "services", "service-com-amazonaws-thing-again"),
    )
    const modelDir = join(source, "services", "service-com-amazonaws-thing-again", "smithy-model")
    writeFileSync(
      join(modelDir, "com-amazonaws-thing-again.json"),
      readFileSync(join(modelDir, "com-amazonaws-thing-thing.json")),
    )
    assert.throws(
      () => extractFixture(source),
      /service-com-amazonaws-thing-thing: its service ID thing is also service-com-amazonaws-thing-again's/,
    )
  })

  test("a folder whose model doesn't load fails the extraction, by name", () => {
    const source = copySource()
    const broken = join(source, "services", "service-com-amazonaws-broken-broken", "smithy-model")
    mkdirSync(broken, { recursive: true })
    writeFileSync(join(broken, "com-amazonaws-broken-broken.json"), '{"smithy":"2.0","shapes":{}}')
    const empty = join(source, "services", "service-com-amazonaws-empty-empty", "smithy-model")
    mkdirSync(empty, { recursive: true })
    assert.throws(
      () => extractFixture(source),
      (error: Error) =>
        error.message.startsWith("2 service folders failed") &&
        error.message.includes("service-com-amazonaws-broken-broken: ") &&
        error.message.includes("service-com-amazonaws-empty-empty: no model"),
    )
  })

  test("resource types: created, recognised but not created, built in, custom", () => {
    const { catalog } = extractFixture()
    const created = Object.fromEntries(
      catalog.resourceTypes.map((t) => [t.resourceType, t.created]),
    )
    assert.deepEqual(created, {
      "AWS::AppConfig::Environment": true, // named by constant in a provisioning module
      "AWS::CDK::Metadata": true, // built in
      "AWS::CloudFormation::CustomResource": true, // sent to its provider
      "AWS::Events::EventBus": true, // dispatched through a module-qualified constant
      "AWS::Glue::Job": false, // recognised, but nothing creates it
      "AWS::KMS::Key": true, // dispatched through a constant defined elsewhere
      "AWS::Lambda::Function": true,
      "AWS::S3::Bucket": true,
    })
  })

  test("provisioner_for is found in either file a release keeps it in", () => {
    const dispatch =
      'const KMS_KEY: &str = "AWS::KMS::Key";\n' +
      "fn provisioner_for(resource_type: &str) -> Option<Provisioner> {\n" +
      "    match resource_type {\n        KMS_KEY => Some(Provisioner::KmsKey),\n        _ => None,\n    }\n}\n"
    for (const path of dispatchFiles) {
      const source = tempDir()
      mkdirSync(dirname(join(source, path)), { recursive: true })
      writeFileSync(join(source, path), dispatch)
      const constants = typeConstantsUnder(join(source, cloudFormationState))
      assert.ok(dispatchedTypes(source, constants).has("AWS::KMS::Key"), path)
    }
  })

  test("a source without provisioner_for is refused", () => {
    const source = tempDir()
    const file = join(source, cloudFormationState, "provisioner.rs")
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, "fn something_else() {}\n")
    assert.throws(() => dispatchedTypes(source, new Map()), /provisioner_for/)
  })

  test("the source paths are every service's model and handlers, and CloudFormation's state", () => {
    assert.deepEqual(sourcePaths(), [
      "/services/service-com-amazonaws-*/smithy-model/*.json",
      "/services/service-com-amazonaws-*/src/ops/*.rs",
      `/${cloudFormationState}/`,
    ])
  })

  test("writing replaces other releases' catalogs, and nothing else", () => {
    const dir = tempDir()
    mkdirSync(join(dir, "1.0.0"))
    writeFileSync(join(dir, "1.0.0", "catalog.json"), "{}")
    mkdirSync(join(dir, "notes"))
    writeFileSync(join(dir, "README.md"), "kept")
    writeCatalog(extractFixture(), dir)
    assert.deepEqual(readdirSync(dir).sort(), ["9.9.9", "README.md", "notes"])
    assert.deepEqual(readdirSync(join(dir, "9.9.9")).sort(), ["catalog.json", "thing.json.gz"])
    const model = JSON.parse(
      gunzipSync(readFileSync(join(dir, "9.9.9", "thing.json.gz"))).toString(),
    )
    assert.ok(model.shapes["example.thing#Thing"], "the model, gzip-compressed")
  })
})

describe("store", () => {
  function fixtureStore(): CatalogStore {
    const dir = tempDir()
    writeCatalog(extractFixture(), dir)
    // A newer release with an empty catalog, to choose between.
    mkdirSync(join(dir, "9.9.10"))
    writeFileSync(
      join(dir, "9.9.10", "catalog.json"),
      JSON.stringify({ release: "9.9.10", source: "def", services: [], resourceTypes: [] }),
    )
    return new CatalogStore(dir, { thing: "Storage" })
  }

  test("releases are ordered by their numbers", () => {
    assert.deepEqual(["1.0.1046", "1.0.999", "1.0.1296"].sort(compareVersions), [
      "1.0.999",
      "1.0.1046",
      "1.0.1296",
    ])
    assert.deepEqual(fixtureStore().releases(), ["9.9.9", "9.9.10"])
  })

  test("an instance uses its release's catalog, or the newest one", () => {
    const store = fixtureStore()
    assert.equal(store.catalogFor("9.9.9"), "9.9.9")
    assert.equal(store.catalogFor("1.2.3"), "9.9.10")
    assert.equal(store.catalogFor(undefined), "9.9.10")
    assert.throws(() => new CatalogStore(tempDir()).catalogFor("1.0.0"), EngineError)
  })

  test("a service comes from the release itself", async () => {
    const store = fixtureStore()
    await assert.rejects(
      store.service("9.9.10", "thing"),
      (e: unknown) => e instanceof EngineError && e.kind === "notFound",
    )
    assert.equal((await store.service("9.9.9", "thing")).id, "thing")
  })

  test("listing gives each service's category and counts its operations", async () => {
    const list = await fixtureStore().listServices("9.9.9")
    assert.deepEqual(list, {
      catalog: "9.9.9",
      services: [
        {
          service: "thing",
          name: "Thing",
          docs: "Thing keeps things & more.",
          category: "Storage",
          operations: 5,
          notImplemented: 3,
        },
      ],
    })
  })

  test("listing puts a service categories.ts doesn't name under Other", async () => {
    const dir = tempDir()
    writeCatalog(extractFixture(), dir)
    const list = await new CatalogStore(dir, {}).listServices("9.9.9")
    assert.deepEqual(
      list.services.map((service) => service.category),
      ["Other"],
    )
  })

  test("describing joins the model and coverage", async () => {
    const description = await fixtureStore().describeService("9.9.9", "thing")
    const implemented = Object.fromEntries(
      description.operations.map((o) => [o.name, o.implemented]),
    )
    assert.deepEqual(implemented, {
      HasIssue: true,
      Missing: false,
      Skipped: false,
      Stubbed: false,
      Works: true,
    })
  })

  test("shapes include every shape reached, and refuse unknown ones", async () => {
    const store = fixtureStore()
    const description = await store.describeService("9.9.9", "thing")
    const input = description.operations.find((o) => o.input)?.input ?? ""
    const shapes = await store.shapes("9.9.9", "thing", [input])
    assert.equal(shapes[0].id, input)
    await assert.rejects(store.shapes("9.9.9", "thing", ["nope#Nope"]), EngineError)
  })
})

/** The services the app has a custom console for (src/frontend/src/features/service-views.ts). */
const customConsoles = [
  "acm",
  "apigateway",
  "apigatewayv2",
  "cloudformation",
  "cloudfront",
  "cloudfrontkeyvaluestore",
  "cloudtrail",
  "cloudwatch",
  "cloudwatchlogs",
  "cognitoidentityprovider",
  "dynamodb",
  "ec2",
  "ecr",
  "ecs",
  "eks",
  "elasticloadbalancingv2",
  "eventbridge",
  "iam",
  "kinesis",
  "kms",
  "lambda",
  "rds",
  "route53",
  "s3",
  "scheduler",
  "secretsmanager",
  "sesv2",
  "sfn",
  "sns",
  "sqs",
  "ssm",
  "sts",
  "wafv2",
  "xray",
]

describe("the shipped catalogs", () => {
  const store = new CatalogStore(catalogsDir)
  const releases = store.releases()
  const newest = releases.at(-1) ?? "none"

  test("hold one release only", () => {
    assert.equal(releases.length, 1, releases.join(", "))
  })

  test("hold the release of the dev shell's aws-emulator; run `just catalog` otherwise", async (t) => {
    const bin = findBinary()
    if (bin === undefined) {
      t.skip("no aws-emulator on PATH")
      return
    }
    const release = await readVersion(bin)
    assert.ok(release !== undefined, "aws-emulator --version names no release")
    assert.deepEqual(releases, [release], `run \`just catalog\` for ${release}`)
  })

  test("S3: 115 operations, two stubs and one unwired", async () => {
    const description = await store.describeService(newest, "s3")
    assert.equal(description.operations.length, 115)
    assert.deepEqual(
      description.operations.filter((o) => !o.implemented).map((o) => o.name),
      ["CreateBucketMetadataTableConfiguration", "SelectObjectContent", "WriteGetObjectResponse"],
    )
  })

  test("a service's protocol is the one the engine calls it with", async () => {
    // CloudWatch offers JSON 1.0, Query and CBOR; the engine speaks JSON 1.0.
    assert.equal((await store.describeService(newest, "cloudwatch")).protocol, "awsJson1_0")
    assert.equal((await store.describeService(newest, "s3")).protocol, "restXml")
  })

  test("Lambda's model binds its resources", async () => {
    const lambda = await store.describeService(newest, "lambda")
    const capacity = lambda.resources.find((r) => r.name === "CapacityProviderResource")
    assert.deepEqual(capacity?.identifiers, {
      CapacityProviderName: "com.amazonaws.lambda#CapacityProviderName",
    })
    assert.equal(capacity?.list, "ListCapacityProviders")
    assert.equal(capacity?.read, "GetCapacityProvider")
  })

  for (const release of releases) {
    test(`${release}: every service the release ships, with the ones with custom consoles`, async () => {
      const services = (await store.listServices(release)).services.map((s) => s.service)
      assert.ok(services.length > 400, `only ${services.length} services`)
      for (const id of customConsoles) {
        assert.ok(services.includes(id), id)
      }
    })

    test(`${release}: categories.ts names every service the release ships (ontology rule 11)`, async () => {
      const services = (await store.listServices(release)).services
      for (const summary of services) {
        assert.ok(serviceCategories[summary.service] !== undefined, summary.service)
        assert.ok(categories.includes(summary.category), summary.service)
        assert.notEqual(summary.category, otherCategory, summary.service)
      }
    })

    test(`${release}: every service describes, and every operation's shapes load`, async () => {
      const list = await store.listServices(release)
      for (const summary of list.services) {
        const description = await store.describeService(release, summary.service)
        assert.ok(description.operations.length > 0, summary.service)
        assert.equal(summary.operations, description.operations.length, summary.service)
        for (const operation of description.operations) {
          const ids = [operation.input, operation.output].filter((id) => id !== undefined)
          await store.shapes(release, summary.service, ids)
        }
      }
    })
  }

  test("categories.ts names only services some release ships", async () => {
    const catalogued = new Set<string>()
    for (const release of releases) {
      for (const summary of (await store.listServices(release)).services) {
        catalogued.add(summary.service)
      }
    }
    const unknown = Object.keys(serviceCategories).filter((id) => !catalogued.has(id))
    assert.deepEqual(unknown, [], "categories.ts names services no catalog has")
  })

  test("every category but Other has a service, and Other none", () => {
    const used = new Set(Object.values(serviceCategories))
    assert.equal(used.has(otherCategory), false)
    const empty = categories.filter((category) => category !== otherCategory && !used.has(category))
    assert.deepEqual(empty, [])
  })
})

/** Copies a folder tree. */
function copyTree(from: string, to: string): void {
  if (existsSync(to)) {
    rmSync(to, { recursive: true })
  }
  mkdirSync(to, { recursive: true })
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const source = join(from, entry.name)
    const target = join(to, entry.name)
    if (entry.isDirectory()) {
      copyTree(source, target)
    } else {
      writeFileSync(target, readFileSync(source))
    }
  }
}
