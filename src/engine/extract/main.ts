// The catalog extractor's command line, run by scripts/catalog.sh (`just catalog`):
//
//   node extract/main.ts paths
//       the source paths to check out, one per line
//   node extract/main.ts extract <release> <commit> <source> <out>
//       extract the release from its source checkout into the catalogs folder

import { extract, sourcePaths } from "./extract.ts"
import { writeCatalog } from "./write.ts"

const [command, ...args] = process.argv.slice(2)

if (command === "paths") {
  for (const path of sourcePaths()) {
    console.log(path)
  }
} else if (command === "extract" && args.length === 4) {
  const [release, commit, source, out] = args
  const result = extract({ release, commit, source })
  writeCatalog(result, out)
  let operations = 0
  let notImplemented = 0
  for (const service of result.catalog.services) {
    operations += service.operations
    notImplemented += service.notImplemented.length
    console.log(
      `${release} ${service.service}: ${service.notImplemented.length} of ${service.operations} operations not implemented`,
    )
  }
  console.log(
    `${release}: ${result.catalog.services.length} services, ${notImplemented} of ${operations} operations not implemented`,
  )
  const notCreated = result.catalog.resourceTypes.filter((type) => !type.created).length
  console.log(
    `${release}: ${notCreated} of ${result.catalog.resourceTypes.length} resource types not created`,
  )
} else {
  console.error("usage: main.ts paths | extract <release> <commit> <source> <out>")
  process.exit(2)
}
