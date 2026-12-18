// Assemblies: strip, check and deploy.

import assert from "node:assert/strict"
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { dirname, join } from "node:path"
import { after, before, describe, test } from "node:test"
import { fileURLToPath } from "node:url"

import { checkAssembly, coverageLookup } from "../src/cdk/check.ts"
import { runDeployment } from "../src/cdk/deploy.ts"
import {
  fileWithin,
  markerFile,
  parseJson,
  references,
  StripError,
  stripAssembly,
  stripTemplate,
} from "../src/cdk/strip.ts"
import { Engine } from "../src/engine.ts"
import { EngineError } from "../src/errors.ts"
import type { WatchdogCommand } from "../src/instances/process.ts"
import type { Connection } from "../src/instances/run-folder.ts"
import type { DeploymentProgress, StripReport } from "../src/protocol.ts"
import { deployWorker, freePort, tempDir, waitUntil, watchdog } from "./fixtures/helpers.ts"
import { skipWithoutEmulator } from "./fixtures/real-emulator.ts"

type Json = Record<string, unknown>

function emptyReport(): StripReport {
  return { stripped: [], kept: [], dropped: [], blockers: [] }
}

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

/** A minimal assembly with one custom resource. */
function newAssembly(dir: string): void {
  write(join(dir, "manifest.json"), "{}")
  write(join(dir, "S.template.json"), `{"Resources": {"CR": {"Type": "Custom::X"}}}`)
}

/** Asserts that fn throws, and that a failed strip left no destination behind. */
function assertNoOutput(dst: string): void {
  assert.equal(existsSync(dst), false, `undeployable output left behind at ${dst}`)
}

describe("strip a template", () => {
  test("removes Custom:: and AWS::CloudFormation::CustomResource types", () => {
    const tpl = parseJson(`{"Resources": {
      "Bucket": {"Type": "AWS::S3::Bucket"},
      "AutoDel": {"Type": "Custom::S3AutoDeleteObjects"},
      "Provider": {"Type": "AWS::CloudFormation::CustomResource"},
      "Fn": {"Type": "AWS::Lambda::Function"}
    }}`) as Json
    const report = emptyReport()
    assert.equal(stripTemplate(tpl, "t.json", new Set(), report), true)
    assert.deepEqual(Object.keys(tpl.Resources as Json).sort(), ["Bucket", "Fn"])
    assert.deepEqual(report.stripped, [
      { template: "t.json", logicalId: "AutoDel", type: "Custom::S3AutoDeleteObjects" },
      { template: "t.json", logicalId: "Provider", type: "AWS::CloudFormation::CustomResource" },
    ])
  })

  test("a template without custom resources is unchanged", () => {
    const tpl = parseJson(`{"Resources": {"Bucket": {"Type": "AWS::S3::Bucket"}}}`) as Json
    assert.equal(stripTemplate(tpl, "t.json", new Set(), emptyReport()), false)
  })

  test("keeps and records the custom resources asked for", () => {
    const tpl = parseJson(
      `{"Resources": {"Seed": {"Type": "Custom::AWS"}, "Drop": {"Type": "Custom::AWS"}}}`,
    ) as Json
    const report = emptyReport()
    stripTemplate(tpl, "t.json", new Set(["Seed"]), report)
    assert.deepEqual(Object.keys(tpl.Resources as Json), ["Seed"])
    assert.deepEqual(report.kept, [{ template: "t.json", logicalId: "Seed", type: "Custom::AWS" }])

    const onlyKept = parseJson(`{"Resources": {"Seed": {"Type": "Custom::AWS"}}}`) as Json
    assert.equal(stripTemplate(onlyKept, "t.json", new Set(["Seed"]), emptyReport()), false)
  })

  test("cleans DependsOn, which alone doesn't block", () => {
    const tpl = parseJson(`{"Resources": {
      "CR": {"Type": "Custom::X"}, "Keep": {"Type": "AWS::SQS::Queue"},
      "A": {"Type": "AWS::SNS::Topic", "DependsOn": "CR"},
      "B": {"Type": "AWS::SNS::Topic", "DependsOn": ["CR", "Keep"]},
      "C": {"Type": "AWS::SNS::Topic", "DependsOn": ["CR"]}
    }}`) as Json
    const report = emptyReport()
    stripTemplate(tpl, "t.json", new Set(), report)
    const resources = tpl.Resources as Record<string, Json>
    assert.equal("DependsOn" in resources.A, false)
    assert.deepEqual(resources.B.DependsOn, ["Keep"])
    assert.equal("DependsOn" in resources.C, false)
    assert.deepEqual(report.blockers, [])
  })

  test("drops Outputs reading a stripped resource, by Ref, GetAtt or Sub", () => {
    const tpl = parseJson(`{
      "Resources": {"CR": {"Type": "Custom::X"}, "B": {"Type": "AWS::S3::Bucket"}},
      "Outputs": {
        "ViaGetAtt": {"Value": {"Fn::GetAtt": ["CR", "Greeting"]}},
        "ViaGetAttStr": {"Value": {"Fn::GetAtt": "CR.Greeting"}},
        "ViaRef": {"Value": {"Ref": "CR"}},
        "ViaSub": {"Value": {"Fn::Sub": "x-\${CR.Greeting}"}},
        "Unrelated": {"Value": {"Ref": "B"}}
      }
    }`) as Json
    const report = emptyReport()
    stripTemplate(tpl, "t.json", new Set(), report)
    assert.deepEqual(Object.keys(tpl.Outputs as Json), ["Unrelated"])
    assert.equal(report.dropped.length, 4)
  })

  test("a resource reading a stripped value blocks; so does an exported Output", () => {
    const tpl = parseJson(`{"Resources": {
      "CR": {"Type": "Custom::X"},
      "Param": {"Type": "AWS::SSM::Parameter", "Properties": {"Value": {"Fn::GetAtt": ["CR", "Out"]}}}
    }, "Outputs": {"G": {"Value": {"Fn::GetAtt": ["CR", "G"]}, "Export": {"Name": "g"}}}}`) as Json
    const report = emptyReport()
    stripTemplate(tpl, "t.json", new Set(), report)
    assert.deepEqual(report.blockers, [
      { template: "t.json", logicalId: "Param", uses: ["CR"] },
      {
        template: "t.json",
        logicalId: "Outputs.G",
        uses: ["CR"],
        reason: "exported: another stack may import it",
      },
    ])
    assert.deepEqual(report.dropped, [])
  })

  test("Fn::Sub variables shadow logical IDs", () => {
    const ids = new Set(["CR"])
    assert.deepEqual(
      references(parseJson(`{"Fn::Sub": ["\${CR}-suffix", {"CR": "literal"}]}`), ids),
      [],
    )
    assert.deepEqual(
      references(parseJson(`{"Fn::Sub": ["\${CR}-\${Other}", {"Other": "literal"}]}`), ids),
      ["CR"],
    )
  })
})

describe("strip an assembly", () => {
  test("copies it, strips nested templates too, and replaces an earlier output", () => {
    const src = join(tempDir(), "cdk.out")
    write(join(src, "manifest.json"), "{}")
    write(
      join(src, "Stack.template.json"),
      `{"Resources": {"CR": {"Type": "Custom::X"}, "Big": {"Type": "AWS::SQS::Queue", "Properties": {"N": 12345678901234567890}}}}`,
    )
    write(
      join(src, "Nested.nested.template.json"),
      `{"Resources": {"Inner": {"Type": "Custom::Y"}}}`,
    )
    write(join(src, "asset.abc", "index.py"), "print('hi')")
    symlinkSync("asset.abc", join(src, "link"))
    const dst = join(tempDir(), "out")
    write(join(dst, markerFile), "")
    write(join(dst, "stale.txt"), "should be removed")

    const report = stripAssembly(src, dst)
    assert.equal(report.stripped.length, 2)
    assert.equal(existsSync(join(dst, "stale.txt")), false)
    assert.equal(readFileSync(join(dst, "asset.abc", "index.py"), "utf8"), "print('hi')")
    assert.equal(readlinkSync(join(dst, "link")), "asset.abc")
    const out = readFileSync(join(dst, "Stack.template.json"), "utf8")
    assert.ok(out.includes("12345678901234567890"), `a large number lost its digits:\n${out}`)
    JSON.parse(out)
    assert.ok(
      readFileSync(join(src, "Stack.template.json"), "utf8").includes("Custom::X"),
      "the source changed",
    )
  })

  test("a blocked strip leaves no output", () => {
    const src = join(tempDir(), "cdk.out")
    write(join(src, "manifest.json"), "{}")
    write(
      join(src, "S.template.json"),
      `{"Resources": {"CR": {"Type": "Custom::X"}, "P": {"Type": "AWS::SSM::Parameter", "Properties": {"Value": {"Ref": "CR"}}}}}`,
    )
    const dst = join(tempDir(), "out")
    assert.throws(() => stripAssembly(src, dst), StripError)
    assertNoOutput(dst)
  })

  /** A parent stack whose nested stack has a custom resource behind Output G. */
  function nestedAssembly(src: string, parentRest: string, metadata: string): void {
    write(join(src, "manifest.json"), "{}")
    write(
      join(src, "Parent.template.json"),
      `{"Resources": {"N": {"Type": "AWS::CloudFormation::Stack", "Metadata": ${metadata}}${parentRest}`,
    )
    write(
      join(src, "Nested.nested.template.json"),
      `{"Resources": {"CR": {"Type": "Custom::X"}}, "Outputs": {"G": {"Value": {"Fn::GetAtt": ["CR", "G"]}}}}`,
    )
  }

  test("a parent resource reading a dropped nested Output blocks, with or without the asset path", () => {
    for (const metadata of [`{"aws:asset:path": "Nested.nested.template.json"}`, "{}"]) {
      const src = join(tempDir(), "cdk.out")
      nestedAssembly(
        src,
        `, "Q": {"Type": "AWS::SSM::Parameter", "Properties": {"Value": {"Fn::GetAtt": ["N", "Outputs.G"]}}}}}`,
        metadata,
      )
      const dst = join(tempDir(), "out")
      assert.throws(
        () => stripAssembly(src, dst),
        (error: unknown) => {
          assert.ok(error instanceof StripError)
          assert.deepEqual(error.report.blockers, [
            { template: "Parent.template.json", logicalId: "Q", uses: ["N.Outputs.G"] },
          ])
          return true
        },
      )
      assertNoOutput(dst)
    }
  })

  test("a parent Output reading a dropped nested Output is dropped too", () => {
    const src = join(tempDir(), "cdk.out")
    nestedAssembly(
      src,
      `}, "Outputs": {"Via": {"Value": {"Fn::Sub": "\${N.Outputs.G}!"}}, "Other": {"Value": {"Fn::GetAtt": ["N", "Outputs.Other"]}}}}`,
      `{"aws:asset:path": "Nested.nested.template.json"}`,
    )
    const dst = join(tempDir(), "out")
    const report = stripAssembly(src, dst)
    assert.deepEqual(report.dropped, [
      { template: "Nested.nested.template.json", outputId: "G" },
      { template: "Parent.template.json", outputId: "Via" },
    ])
    const parent = readFileSync(join(dst, "Parent.template.json"), "utf8")
    assert.ok(!parent.includes(`"Via"`) && parent.includes(`"Other"`), parent)
  })

  test("a parent Output reading a dropped nested Output, but exported, blocks", () => {
    const src = join(tempDir(), "cdk.out")
    nestedAssembly(
      src,
      `}, "Outputs": {"Via": {"Value": {"Fn::GetAtt": ["N", "Outputs.G"]}, "Export": {"Name": "via"}}}}`,
      `{"aws:asset:path": "Nested.nested.template.json"}`,
    )
    assert.throws(
      () => stripAssembly(src, join(tempDir(), "out")),
      (error: unknown) => {
        assert.ok(error instanceof StripError)
        assert.deepEqual(error.report.blockers, [
          {
            template: "Parent.template.json",
            logicalId: "Outputs.Via",
            uses: ["N.Outputs.G"],
            reason: "exported: another stack may import it",
          },
        ])
        return true
      },
    )
  })

  test("asset folders are never scanned for templates", () => {
    const src = join(tempDir(), "cdk.out")
    newAssembly(src)
    const fixture = join("asset.abc", "fixtures", "x.template.json")
    write(join(src, fixture), `{"Resources": {"CR": {"Type": "Custom::X"}}}`)
    write(join(src, "asset.def", "bad.template.json"), "not json")
    const dst = join(tempDir(), "out")
    const report = stripAssembly(src, dst)
    assert.deepEqual(
      report.stripped.map((s) => s.template),
      ["S.template.json"],
    )
    assert.ok(readFileSync(join(dst, fixture), "utf8").includes("Custom::X"))
  })

  test("a template that doesn't parse fails the strip and leaves no output", () => {
    const src = join(tempDir(), "cdk.out")
    newAssembly(src)
    write(join(src, "Z.template.json"), "not json")
    const dst = join(tempDir(), "out")
    assert.throws(() => stripAssembly(src, dst), /Z\.template\.json/)
    assertNoOutput(dst)
  })

  test("keeping an ID that names no custom resource fails, naming it once", () => {
    const src = join(tempDir(), "cdk.out")
    newAssembly(src)
    const dst = join(tempDir(), "out")
    assert.throws(
      () => stripAssembly(src, dst, ["CR", "Typo", "Typo"]),
      /names no custom resource: Typo$/,
    )
    assertNoOutput(dst)
  })

  test("keeps <, > and & as written", () => {
    const src = join(tempDir(), "cdk.out")
    write(join(src, "manifest.json"), "{}")
    write(
      join(src, "S.template.json"),
      `{"Resources": {"CR": {"Type": "Custom::X"}, "F": {"Type": "AWS::Lambda::Function", "Properties": {"Code": {"ZipFile": "a < b && c > d"}}}}}`,
    )
    const dst = join(tempDir(), "out")
    stripAssembly(src, dst)
    assert.ok(readFileSync(join(dst, "S.template.json"), "utf8").includes("a < b && c > d"))
  })

  test("a relative symlink leaving the assembly still reaches its target", () => {
    const root = tempDir()
    write(join(root, "shared", "data.txt"), "shared")
    const src = join(root, "cdk.out")
    newAssembly(src)
    symlinkSync(join("..", "shared"), join(src, "shared"))
    const dst = join(tempDir(), "elsewhere", "out")
    stripAssembly(src, dst)
    assert.equal(readFileSync(join(dst, "shared", "data.txt"), "utf8"), "shared")
  })

  test("modes are kept, whatever the umask", () => {
    const src = join(tempDir(), "cdk.out")
    newAssembly(src)
    const exe = join(src, "asset.abc", "run.sh")
    write(exe, "#!/bin/sh\n")
    chmodSync(exe, 0o777)
    const dst = join(tempDir(), "out")
    stripAssembly(src, dst)
    assert.equal(statSync(join(dst, "asset.abc", "run.sh")).mode & 0o777, 0o777)
  })

  test("a symlinked template becomes a file; its target is untouched", () => {
    const root = tempDir()
    const target = join(root, "real.template.json")
    write(target, `{"Resources": {"CR": {"Type": "Custom::X"}}}`)
    chmodSync(target, 0o640)
    const src = join(root, "cdk.out")
    write(join(src, "manifest.json"), "{}")
    symlinkSync(target, join(src, "S.template.json"))
    const dst = join(root, "out")
    const report = stripAssembly(src, dst)
    assert.equal(report.stripped.length, 1)
    const info = lstatSync(join(dst, "S.template.json"))
    assert.ok(info.isFile(), "the output template is still a symlink")
    assert.equal(info.mode & 0o777, 0o640)
    assert.ok(readFileSync(target, "utf8").includes("Custom::X"), "the symlink's target changed")
  })

  test("destinations that would damage the source or other data are refused", () => {
    const cases: [string, (root: string, src: string) => string, string][] = [
      ["same as source", (_, src) => src, "is the source assembly"],
      ["same as source via ..", (_, src) => join(src, "x", ".."), "is the source assembly"],
      ["inside source", (_, src) => join(src, "emu"), "inside the source"],
      ["contains source", (root) => root, "contains the source"],
      [
        "symlink to source",
        (root, src) => {
          symlinkSync(src, join(root, "link"))
          return join(root, "link")
        },
        "is the source assembly",
      ],
      [
        "non-empty foreign folder",
        (root) => {
          write(join(root, "important", "notes.txt"), "precious")
          return join(root, "important")
        },
        "was not created by slipwork",
      ],
      [
        "existing file",
        (root) => {
          write(join(root, "file"), "x")
          return join(root, "file")
        },
        "not a directory",
      ],
      ["new path", (root) => join(root, "out", "nested"), ""],
      [
        "empty folder",
        (root) => {
          mkdirSync(join(root, "empty"))
          return join(root, "empty")
        },
        "",
      ],
    ]
    for (const [name, destination, wantError] of cases) {
      const root = tempDir()
      const src = join(root, "cdk.out")
      newAssembly(src)
      const dst = destination(root, src)
      if (wantError) {
        assert.throws(() => stripAssembly(src, dst), new RegExp(wantError), name)
      } else {
        stripAssembly(src, dst)
        assert.ok(existsSync(join(dst, markerFile)), `${name}: no marker`)
      }
      assert.ok(existsSync(join(src, "S.template.json")), `${name}: source damaged`)
      if (existsSync(join(root, "important", "notes.txt"))) {
        assert.equal(readFileSync(join(root, "important", "notes.txt"), "utf8"), "precious", name)
      }
    }
  })

  test("a folder without manifest.json isn't an assembly", () => {
    assert.throws(() => stripAssembly(tempDir(), join(tempDir(), "out")), /not a cloud assembly/)
  })

  test("fileWithin compares files, not names", () => {
    const root = tempDir()
    const dir = join(root, "src")
    mkdirSync(join(dir, "sub"), { recursive: true })
    const cases: [string, boolean, boolean][] = [
      [dir, true, false],
      [join(dir, "sub"), false, true],
      [join(dir, "sub", "missing", "deeper"), false, true],
      [join(root, "other"), false, false],
      [root, false, false],
    ]
    for (const [path, same, inside] of cases) {
      assert.deepEqual(fileWithin(dir, path), { same, inside }, path)
    }
  })
})

describe("check an assembly", () => {
  const coverage = coverageLookup([
    { resourceType: "AWS::S3::Bucket", created: true },
    { resourceType: "AWS::Lambda::Function", created: true },
    { resourceType: "AWS::Glue::Job", created: false },
    { resourceType: "AWS::CloudFormation::CustomResource", created: true },
  ])

  function assembly(): string {
    const dir = tempDir()
    write(
      join(dir, "App.template.json"),
      `{"Resources": {
        "Bucket": {"Type": "AWS::S3::Bucket", "Metadata": {"aws:cdk:path": "App/Bucket/Resource"}},
        "Seed": {"Type": "Custom::AWS"},
        "Handler": {"Type": "AWS::Lambda::Function"},
        "Nested": {"Type": "AWS::CloudFormation::Stack"}
      }}`,
    )
    write(
      join(dir, "AppNested.nested.template.json"),
      `{"Resources": {"Job": {"Type": "AWS::Glue::Job"}, "Greeting": {"Type": "AWS::CloudFormation::CustomResource"}}}`,
    )
    // Asset folders hold code and files, never templates to check.
    write(
      join(dir, "asset.abc", "fake.template.json"),
      `{"Resources": {"Fake": {"Type": "AWS::Glue::Job"}}}`,
    )
    return dir
  }

  test("lists every resource, not created first, custom resources marked", () => {
    const checked = checkAssembly(assembly(), coverage)
    assert.deepEqual(
      checked.map((r) => `${r.logicalId}:${r.created}`),
      // Nested's type isn't in the release's list, so nothing creates it.
      ["Nested:false", "Job:false", "Bucket:true", "Handler:true", "Seed:true", "Greeting:true"],
    )
    const seed = checked.find((r) => r.logicalId === "Seed")
    assert.equal(seed?.type, "Custom::AWS")
    assert.equal(seed?.custom, true)
    const bucket = checked.find((r) => r.logicalId === "Bucket")
    assert.equal(bucket?.path, "App/Bucket/Resource")
    assert.equal(bucket?.template, "App.template.json")
    assert.equal(
      checked.find((r) => r.logicalId === "Job")?.template,
      "AppNested.nested.template.json",
    )
  })

  test("without a catalog, nothing is marked created or not", () => {
    const checked = checkAssembly(assembly(), coverageLookup(undefined))
    assert.ok(checked.every((r) => r.created === undefined))
  })

  test("a folder without templates is refused", () => {
    const dir = tempDir()
    write(join(dir, "manifest.json"), "{}")
    assert.throws(() => checkAssembly(dir, coverage), /no stack templates/)
  })
})

describe("deploy worker failures", () => {
  const fixture = fileURLToPath(new URL("./testdata/assembly/", import.meta.url))
  const connection: Connection = {
    endpoint: "https://127.0.0.1:1",
    region: "us-east-1",
    accessKeyId: "test",
    secretAccessKey: "test",
    ca: "",
  }

  /** Runs a deployment with a worker script holding source; resolves with its error. */
  async function deployWith(worker: WatchdogCommand): Promise<EngineError> {
    try {
      await runDeployment({
        worker,
        assembly: fixture,
        connection,
        account: "000000000000",
        onProgress: () => {},
      })
    } catch (error) {
      assert.ok(error instanceof EngineError, `not an EngineError: ${error}`)
      return error
    }
    assert.fail("the deployment succeeded")
  }

  function workerScript(source: string): WatchdogCommand {
    const script = join(tempDir(), "worker.mjs")
    writeFileSync(script, source)
    return { node: deployWorker.node, script }
  }

  test("a worker that can't be started fails the deployment", async () => {
    const error = await deployWith({ node: join(tempDir(), "no-node"), script: "worker.mjs" })
    assert.equal(error.kind, "unavailable")
  })

  test("a worker that exits before reading its request fails the deployment", async () => {
    const error = await deployWith(workerScript("process.exit(1)\n"))
    assert.equal(error.kind, "instance")
  })

  test("a worker line that isn't JSON fails the deployment, not the app", async () => {
    const error = await deployWith(
      workerScript('import { writeSync } from "node:fs"\nwriteSync(3, "not json\\n")\n'),
    )
    assert.equal(error.kind, "instance")
    assert.match(error.message, /not json/)
  })
})

describe("deploy onto a real emulator", { skip: skipWithoutEmulator }, () => {
  const fixture = fileURLToPath(new URL("./testdata/assembly/", import.meta.url))
  const home = tempDir()
  const savedHome = process.env.HOME
  const progress: DeploymentProgress[] = []
  let engine: Engine
  let instance: string

  before(async () => {
    process.env.HOME = home
    engine = new Engine(
      {
        version: "test",
        catalogs: fileURLToPath(new URL("../catalogs/", import.meta.url)),
        watchdog,
        deployWorker,
        home,
      },
      (method, params) => {
        if (method === "deployment.progress") progress.push(params as DeploymentProgress)
      },
    )
    const started = await engine.request("instances.start", { port: await freePort() })
    assert.ok(started.ok, JSON.stringify(started))
    instance = started.result.id
    await waitUntil(async () => {
      const listed = await engine.request("instances.list", {})
      return listed.ok && listed.result.some((i) => i.id === instance && i.healthy)
    }, 60_000)
  })

  after(async () => {
    await engine.shutdown()
    process.env.HOME = savedHome
  })

  /** Every file in the assembly with its contents, to show nothing wrote into it. */
  function snapshot(dir: string): string {
    return readdirSync(dir, { recursive: true, encoding: "utf8" })
      .sort()
      .map((name) => {
        const path = join(dir, name)
        return statSync(path).isFile() ? `${name}:${readFileSync(path, "utf8")}` : name
      })
      .join("\n")
  }

  test("a stripped assembly deploys; the result still names the custom resource", async () => {
    const stripped = join(tempDir(), "stripped")
    const report = await engine.request("assembly.strip", {
      assembly: fixture,
      destination: stripped,
    })
    assert.ok(report.ok, JSON.stringify(report))
    assert.deepEqual(
      report.result.stripped.map((s) => s.logicalId),
      ["Greeting"],
    )

    const before = snapshot(stripped)
    const deployed = await engine.request("assembly.deploy", { instance, assembly: stripped })
    assert.ok(deployed.ok, JSON.stringify(deployed))
    assert.deepEqual(
      deployed.result.stacks.map((s) => s.name),
      ["SlipworkTestStack"],
    )
    assert.match(deployed.result.stacks[0].outputs.QueueUrl ?? "", /SlipworkTestStack/)
    assert.equal(snapshot(stripped), before, "the deployment wrote into the assembly")
    assert.ok(progress.length > 0, "no progress reached the app")

    // Checked against the original, the custom resource is listed (rule 9).
    const checked = await engine.request("assembly.check", { instance, assembly: fixture })
    assert.ok(checked.ok)
    assert.ok(checked.result.resources.some((r) => r.logicalId === "Greeting" && r.custom))
  })

  test("deploying again needs the person to confirm the update", async () => {
    const stripped = join(tempDir(), "stripped")
    await engine.request("assembly.strip", { assembly: fixture, destination: stripped })
    const refused = await engine.request("assembly.deploy", { instance, assembly: stripped })
    assert.equal(refused.ok, false)
    if (!refused.ok) {
      assert.equal(refused.error.code, "UpdateNeedsConfirmation", refused.error.message)
    }
    const confirmed = await engine.request("assembly.deploy", {
      instance,
      assembly: stripped,
      confirmUpdate: true,
    })
    assert.ok(confirmed.ok, JSON.stringify(confirmed))
    const result = confirmed.result
    assert.deepEqual(
      result.customResources.map((r) => r.logicalId),
      [],
      "the stripped assembly has no custom resources left",
    )
  })

  test("an external instance is never deployed onto", async () => {
    engine.registry.attach(await freePort())
    const external = engine.registry.all().find((i) => i.ownership === "external")
    const refused = await engine.request("assembly.deploy", {
      instance: external?.id ?? "",
      assembly: fixture,
    })
    assert.equal(refused.ok, false)
    if (!refused.ok) {
      assert.equal(refused.error.kind, "conflict")
    }
  })
})
