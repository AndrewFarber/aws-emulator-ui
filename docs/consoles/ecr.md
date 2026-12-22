# ECR console (`ecr`)

Status: done (iteration 2)
Release: 1.0.1296 · Category: Containers · Custom console: Repositories (`/ecr`: name, URI,
tag mutability, scan on push, created; create, delete) and a repository's page
(`/ecr/$repository`: details, then tabs: Images (filter, references to copy, the manifest, add
and remove tags, delete one, several or every untagged image, a test-image push, Docker push
commands), Settings (tag mutability with exclusions, scan on push, encryption, tags), Lifecycle
policy (JSON, its rules in words, a preview) and Permissions (the repository policy as JSON))

## Research

### Model

62 operations, all 62 implemented (JSON 1.1, API 2015-09-21). The model binds no model
resources, so the generic console groups operations by noun. The nouns that matter for a
console:

- Repository: `CreateRepository`, `DescribeRepositories`, `DeleteRepository` (`force` deletes
  its images too), and its settings after creation: `PutImageTagMutability`,
  `PutImageScanningConfiguration` (AWS calls it deprecated in favour of registry scanning),
  tags through `ListTagsForResource`, `TagResource`, `UntagResource`. Encryption is set only at
  creation.
- Image: `DescribeImages` (tags, digest, size, pushed time, manifest and artifact media types,
  scan status and findings summary, last recorded pull time, image status), `ListImages` (IDs
  only), `BatchGetImage` (the manifest), `BatchDeleteImage` (by tag: removes that tag; by
  digest: the image and every tag), `PutImage` (a manifest under a tag: how a retag works
  without Docker). Both list operations filter by `tagStatus` (`TAGGED`, `UNTAGGED`, `ANY`) and
  `imageStatus` (`ACTIVE`, `ARCHIVED`, `ACTIVATING`).
- Layers, the API Docker's push and pull stand on: `BatchCheckLayerAvailability`,
  `InitiateLayerUpload`, `UploadLayerPart`, `CompleteLayerUpload`, `GetDownloadUrlForLayer`.
- Scanning: `StartImageScan`, `DescribeImageScanFindings`.
- Lifecycle policy: `PutLifecyclePolicy`, `GetLifecyclePolicy` (with `lastEvaluatedAt`),
  `DeleteLifecyclePolicy`, `StartLifecyclePolicyPreview`, `GetLifecyclePolicyPreview`
  (`IN_PROGRESS`, `COMPLETE`, `EXPIRED`, `FAILED`). Actions are `EXPIRE` and `TRANSITION` (to
  the archive storage class).
- Repository policy: `SetRepositoryPolicy`, `GetRepositoryPolicy`, `DeleteRepositoryPolicy`.
- Docker login: `GetAuthorizationToken`.
- The registry as a whole: `DescribeRegistry`, registry policy, registry scanning
  configuration, replication (and replication backfills), pull through cache rules, repository
  creation templates, signing configuration, pull time update exclusions, account settings.
- Newer image features: `UpdateImageStorageClass` (archive), `ListImageReferrers` (OCI
  referrers such as signatures and SBOMs), `DescribeImageReplicationStatus`,
  `DescribeImageSigningStatus`.

Tag mutability has four values in this model: `MUTABLE`, `IMMUTABLE`,
`IMMUTABLE_WITH_EXCLUSION` and `MUTABLE_WITH_EXCLUSION`, the last two with
`imageTagMutabilityExclusionFilters` (wildcards). Scan status has eleven values, from
`IN_PROGRESS` and `COMPLETE` to `UNSUPPORTED_IMAGE` and `IMAGE_ARCHIVED`.

Resource types: `AWS::ECR::Repository`, `AWS::ECR::PullThroughCacheRule`,
`AWS::ECR::PullTimeUpdateExclusion`, `AWS::ECR::SigningConfiguration` and
`AWS::ECR::PublicRepository` are created; `AWS::ECR::RegistryPolicy` and
`AWS::ECR::ReplicationConfiguration` are not. The release doesn't recognise
`AWS::ECR::RepositoryCreationTemplate` or `AWS::ECR::RegistryScanningConfiguration`, so they
are not created either.

Every operation is implemented, so coverage rules nothing out; the probe decides what behaves.

### Console before iteration 2

Two pages, from `src/frontend/src/features/ecr/` and `src/frontend/src/api/ecr/`:

- **Repositories** (`/ecr`): a table of name (opens the repository), URI, tag mutability as a
  badge, scan on push and created time, from `DescribeRepositories` (all pages). Create
  repository: name, tag mutability (mutable or immutable), scan on push, encryption (AES-256 or
  a KMS key, with "this can't be changed later"); it opens the new repository. Delete per row,
  confirmed, with a "Delete its images too" switch (`force`).
- **A repository** (`/ecr/$repository`), one long page of sections:
  - Details: URI, ARN, tag mutability, scan on push, encryption, created.
  - Images: a table of tags (or "untagged"), a shortened digest (full on hover), size, pushed
    time, and a scan column once any image has a scan status; Delete per image by digest,
    confirmed. "Push test image" with a tag pushes a one-layer OCI image through
    `BatchCheckLayerAvailability`, the three layer upload operations and `PutImage`, so images
    can be tried without Docker.
  - Push commands: a block of shell for Docker (trust the instance's CA under
    `/etc/docker/certs.d`, log in with `get-login-password` and the instance's own profile, tag,
    push), using the instance's endpoint as the registry because the URI ECR reports names a
    host that doesn't resolve.
  - Lifecycle policy: a JSON editor with a starter (expire untagged images older than 14 days),
    Save, Delete (confirmed), and Preview, which polls every second while `IN_PROGRESS` and
    then lists what would expire (tags, digest, pushed, rule, action).
  - Repository policy: a JSON editor with a starter (let the account pull), Save, Delete
    (confirmed).

What's missing or awkward, measured against the use cases below:

- **Seeing an image:** nothing beyond the table's row. No manifest or media type, no platform,
  no config (entrypoint, command, environment, labels, created), no layers and sizes, no
  platforms of a multi-architecture index. The person can't check what a build produced.
- **Using an image elsewhere:** no copy buttons. The reference a Lambda function or task
  definition needs (URI with a tag, or with a digest) has to be assembled by hand from the
  repository URI and a digest the table shortens; there is no pull command. The push commands
  block has no copy button either.
- **Tags:** no way to add a tag to an image (retag), or to remove one tag without deleting the
  image. Delete always goes by digest, taking every tag, which differs from what
  `docker rmi`-minded people expect.
- **Cleaning up:** one image at a time. No selection of several, no "tagged / untagged"
  filter, no "delete untagged images". Deleting a repository is the only bulk reset.
- **Repository settings:** shown, never editable after creation: tag mutability, scan on push.
  Tag mutability with exclusions isn't offered at creation and isn't shown: the list's badge
  reads "Mutable" for anything but `IMMUTABLE`, so `IMMUTABLE_WITH_EXCLUSION` (which the CDK
  sets with `TagMutability.IMMUTABLE_WITH_EXCLUSION`) shows as Mutable. Repository tags
  (`ListTagsForResource`) aren't shown at all.
- **Scanning:** a scan column only. No "Scan" action (`StartImageScan`) and no findings
  (`DescribeImageScanFindings`), though both are implemented.
- **Lifecycle policy:** raw JSON only; rules aren't readable at a glance (priority, which
  images, the count or age, the action). `lastEvaluatedAt` is fetched and never shown. The
  preview runs the draft, but there's no "apply this as the policy" after a good preview.
- **Repositories list:** no image count or last push, no filter; the CDK bootstrap's container
  assets repository (where `DockerImageAsset` pushes) looks like any other.
- **Layout:** every section stacks on one page, so a repository with a dozen images and two
  JSON editors is long; AWS splits the same into Summary, Images, Permissions, Lifecycle policy
  and Tags.
- **Push commands:** they need `sudo` to copy the CA into Docker's certificate folder, and
  assume Docker; nothing says whether the registry API answers (the probe checks).
- **Who uses it:** no link to the Lambda functions or stacks referencing an image in the
  repository.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-18):
GitHub code search counts, AWS's SDK basics scenario, and what the CDK's constructs create.

| Operation | TypeScript (`<Op>Command`) | Python (`"ecr"` and `<op>(`) |
| --- | --- | --- |
| DescribeImages | 590 | 2,772 |
| DescribeRepositories | 381 | 2,016 |
| CreateRepository | 355 | 4,888 (inflated: other clients' `create_repository`) |
| GetAuthorizationToken | 254 | 2,168 |
| DeleteRepository | 239 | |
| SetRepositoryPolicy | 188 | |
| BatchCheckLayerAvailability | 168 | |
| ListImages | 156 | 5,296 (inflated: Docker SDKs' `list_images`) |
| PutImage | 140 | |
| BatchDeleteImage | 139 | 550 |
| PutLifecyclePolicy | 118 | |
| BatchGetImage | 95 | |
| DescribeImageScanFindings | 76 | |
| PutImageTagMutability | 71 | |
| StartImageScan | 39 | |
| PutReplicationConfiguration | 32 | |
| CreatePullThroughCacheRule | 21 | |

Counts are GitHub's estimates, with forks, vendored code and tests. `ListTagsForResourceCommand`
returned 5,000 because many services share the name, so it says nothing about ECR. The Python
query needs `"ecr"` somewhere in the file, which still lets unrelated `create_repository` and
`list_images` calls in. The counts are small next to S3's: most people reach ECR through
Docker, the CDK or CI, not through the SDK.

- **AWS's basics scenario** (Java, Kotlin, Python): CreateRepository, SetRepositoryPolicy,
  GetRepositoryPolicy, GetAuthorizationToken, DescribeRepositories (for the URI),
  StartLifecyclePolicyPreview (Python: PutLifecyclePolicy), a Docker push, DescribeImages to
  verify, DeleteRepository with `force`.
  [scenario](https://docs.aws.amazon.com/code-library/latest/ug/ecr_example_ecr_Scenario_RepositoryManagement_section.html)
- **The CDK:** `ecr.Repository` sets scan on push, tag mutability (all four values, with
  wildcard exclusion filters, at most 5), encryption (AES-256 by default, or KMS),
  lifecycle rules (`addLifecycleRule`, in order), the repository policy
  (`addToResourcePolicy`), and `emptyOnDelete` with a `DESTROY` removal policy (the
  repository's own `EmptyOnDelete` property, (unverified)); the default removal policy orphans
  the repository, so it outlives its stack. `grantPull` and `grantPush` name the layer
  operations. [aws_ecr](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_ecr-readme.html)
- **CDK assets:** a `DockerImageAsset` (and so `DockerImageFunction` and
  `ContainerImage.fromAsset`) is built with Docker and pushed to a repository the bootstrap
  creates, tagged with a hash of its contents.
  [build-containers](https://docs.aws.amazon.com/cdk/v2/guide/build-containers.html)
  Its name, `cdk-hnb659fds-container-assets-<account>-<region>`, is (unverified). AWS Emulator UI's
  e2e is Docker-free, so a person sees this repository fill only when they deploy with Docker.

Tiers:

- **Core:** DescribeRepositories, CreateRepository, DeleteRepository (with `force`),
  DescribeImages, BatchDeleteImage, GetAuthorizationToken (for Docker's login). The top of the
  counts, and every step of the basics scenario. The layer upload operations and PutImage are
  core to pushing, but Docker calls the registry API, not these; the console uses them only for
  its test image.
- **Common:** BatchGetImage and PutImage (read a manifest; retag), the repository policy trio,
  the lifecycle policy operations and its preview (the CDK's `addLifecycleRule`),
  PutImageTagMutability, tags (ListTagsForResource, TagResource, UntagResource),
  StartImageScan and DescribeImageScanFindings (scan on push is a common CDK prop),
  PutImageScanningConfiguration, ListImages (IDs only; DescribeImages does more).
- **Rare or production-only:** replication and backfills (cross-region and cross-account, and
  `AWS::ECR::ReplicationConfiguration` isn't created), pull through cache rules (they fetch
  from an upstream registry), repository creation templates (they serve those two), registry
  policy and registry scanning (account-wide), signing configuration and signing status,
  account settings, pull time update exclusions, archive storage class, referrers,
  GetDownloadUrlForLayer (Docker's pull path). Each stays reachable from the generic console.

### Use cases

For a person running the emulator locally, most frequent first:

1. See what got pushed: find the repository a stack or script created (or the CDK's assets
   repository), list its images with tags, digest, size and push time, and check that the tag
   a Lambda function or task definition refers to exists.
2. Get an image's reference: copy the URI with a tag or a digest, a pull command, or the login
   command for this instance, to paste into a stack, a test or a terminal.
3. Push an image to test with: with Docker (push commands that work against the instance), or
   without it (the test image), then point a function at it.
4. Move a tag: retag an existing image (`latest` to a new digest, `v2` beside `v1`) to see what
   a consumer picks up, without rebuilding.
5. Reset state: delete images (several, or every untagged one), remove one tag, or delete a
   repository with its images.
6. Look inside an image: its manifest and media type, platform, entrypoint, command,
   environment and labels, layers and sizes, the platforms of a multi-architecture index.
7. Check what the CDK configured: tag mutability and its exclusions, scan on push, encryption,
   lifecycle rules, the repository policy, tags; change one to try a variant.
8. Try lifecycle rules: preview what a policy would expire against the images present, then
   save it.
9. Check immutability: push the same tag twice and see the second refused.
10. Scan an image and read its findings (only if the release produces any; see Probe).

### How AWS presents it

Researched 2026-12-18 from the ECR user guide; items marked (unverified) come from general
knowledge of the console, not from a page read. The guide describes fields more than layout.

- **Navigation:** Private registry > Repositories, with Private and Public tabs; the registry's
  own settings (permissions, replication, scanning, pull through cache, creation templates)
  sit under Private registry (unverified as a list).
  [repository-info](https://docs.aws.amazon.com/AmazonECR/latest/userguide/repository-info.html)
- **A repository** opens on Images; its menu has Summary (details and pull counts), Images,
  Permissions (the repository policy), Lifecycle Policy (rules and the lifecycle events
  history) and Tags. The page shows images with size and SHA digest, the scan frequency, any
  pull through cache rule and the encryption setting. Columns aren't documented.
  [repository-info](https://docs.aws.amazon.com/AmazonECR/latest/userguide/repository-info.html)
- **Create repository:** name (with an optional namespace, `project-a/nginx-web-app`, up to
  256 characters, lowercase), image tag immutability (Mutable or Immutable, each with an
  optional exclusion box of tag names or wildcards), encryption (AES-256 or AWS KMS, single or
  dual layer; the `aws/ecr` managed key by default, or a customer managed key), and image
  scanning, which AWS recommends setting at the registry level.
  [repository-create](https://docs.aws.amazon.com/AmazonECR/latest/userguide/repository-create.html)
- **Edit repository** (Actions > Edit): tag immutability and its exclusions can change;
  encryption is read-only.
  [image-tag-mutability](https://docs.aws.amazon.com/AmazonECR/latest/userguide/image-tag-mutability.html)
- **An image's details:** image URI, tags, artifact media type, manifest type, scanning
  status, size in MB, push time, replication status. Docker's own `docker images` shows the
  uncompressed size, larger than the console's.
  [image-info](https://docs.aws.amazon.com/AmazonECR/latest/userguide/image-info.html)
- **Delete images:** checkboxes on the image list, then Delete, with a dialog listing them.
  By tag, `batch-delete-image` removes that tag (the image goes with its last tag); by digest,
  the image and all its tags.
  [delete_image](https://docs.aws.amazon.com/AmazonECR/latest/userguide/delete_image.html)
- **Retag:** documented for the CLI only: `batch-get-image` for the manifest, `put-image` with
  a new tag. [image-retag](https://docs.aws.amazon.com/AmazonECR/latest/userguide/image-retag.html)
- **Lifecycle policy:** a list of rules, each made with a form: rule priority, description,
  image status (tagged by wildcard, tagged by prefix, untagged, any), tag patterns, match
  criteria (days since created, days since last pull, days since archived, or image count),
  action (expire or archive).
  [lp_creation](https://docs.aws.amazon.com/en_en/AmazonECR/latest/userguide/lp_creation.html)
  Previews are "test rules": edit them, Save and run test, read "Image matches for test
  lifecycle rules", then **Apply as lifecycle policy**.
  [lpp_creation](https://docs.aws.amazon.com/en_en/AmazonECR/latest/userguide/lpp_creation.html)
- **Scan findings:** listed by severity from the CVE database, reached by choosing an image
  tag. A manual scan is limited to once per image per 24 hours (unverified).
  [describe-scan-findings](https://docs.aws.amazon.com/AmazonECR/latest/userguide/describe-scan-findings.html)
- **View push commands:** a dialog with the login, build, tag and push commands for the
  repository (unverified; the getting-started page gives the commands only for the CLI).
  [getting-started-console](https://docs.aws.amazon.com/AmazonECR/latest/userguide/getting-started-console.html)

### How others present it

- **Google Artifact Registry:** the "Manage images" page refused the fetch (robots), so
  nothing about its console is confirmed here.
- **Azure Container Registry (portal):** Services > Repositories lists repositories; a
  repository lists its tags; the overview shows the login server. The pages read describe no
  columns, tag pages or actions.
  [repositories](https://learn.microsoft.com/en-us/azure/container-registry/container-registry-repositories),
  [get started](https://learn.microsoft.com/en-us/Azure/container-registry/container-registry-get-started-portal)
- **Oracle Cloud's Container Registry:** an image's page has tabs Details (size, pushed when
  and by whom, pull count), Versions, Layers (each layer's digest), Signatures, Scan Results and
  Tags, and a **Copy pull command**. Worth taking: layers as a tab; the copy button.
  [image details](https://docs.oracle.com/iaas/Content/Registry/Tasks/registryviewingimagedetails.htm)
- **Harbor** (self-hosted registry): artifacts listed by digest with Tags, Size,
  Vulnerabilities, Annotations, Push Time and Pull Time; three copy buttons (pull by digest, by
  the first tag, the repository); a filter for tagged or untagged; select several to delete;
  Copy Digest; copy an artifact to another repository; an image index opens as a list of its
  platforms.
  [repositories](https://goharbor.io/docs/main/working-with-projects/working-with-images/repositories/),
  [artifact list](https://container-registry.com/docs/2.16/user-manual/images/the-artifact-list/)
  Worth taking: pull commands by tag and by digest; the tagged/untagged filter; an index's
  platforms.
- **Docker Desktop's Images page** (local images, not a registry): tag, image ID, created and
  size, with copy on hover; filters for in use, unused and dangling; bulk delete; a details
  page with architecture, `CMD`, `ENTRYPOINT`, ports, environment and labels (newer UI), or
  layers, vulnerabilities and packages (classic UI). Worth taking: the config fields people
  check after a build; "dangling" as a filter.
  [images](https://docs.docker.com/desktop/use-desktop/images/)
- **docker-registry-ui** (a web UI for the plain registry): tags with size and digest,
  multi-select delete, image history with the Dockerfile's steps, a copy pull command, a
  search bar.
  [README](https://github.com/Joxit/docker-registry-ui/blob/b6604421bb27393c7c4204c11779d34ed270ca5f/README.md)
- **LocalStack's resource browser:** create a repository (registry ID, name, tags), open one,
  **View Push Commands**, remove selected repositories; its repository URIs come in a
  resolvable `localhost.localstack.cloud` form.
  [ecr](https://docs.localstack.cloud/aws/services/ecr/)
- **AWS Toolkit for VS Code:** an ECR tree of repositories and tags; create a repository;
  Delete Tag (which deletes the images under it); delete a repository. No copy URI.
  [ecr-working](https://docs.aws.amazon.com/toolkit-for-vscode/latest/userguide/ecr-working.html)

Not confirmed from docs: Artifact Registry's console, Azure's tag page, Harbor's artifact
details tabs.

Ideas ranked for a person running the emulator locally:

1. Copy buttons on each image: URI with its tag, URI with its digest, `docker pull` for each,
   and the full digest (Harbor, Oracle, Docker Desktop). The reference is what a stack or test
   needs next.
2. An image's details where it's listed (a side panel or page): manifest media type and
   artifact type, size, push time, platform, entrypoint, command, environment, labels, layers
   with sizes, an index's platforms (Oracle's tabs, Docker Desktop, Harbor). The manifest comes
   from `BatchGetImage`; the config needs a blob read, which the probe checks.
3. Select several images and delete them; filter tagged or untagged; "delete untagged images"
   (AWS's checkboxes, Harbor's filter, Docker Desktop's dangling).
4. Tag actions that say what they do: add a tag (retag through `BatchGetImage` and `PutImage`,
   AWS's documented method), remove one tag (`BatchDeleteImage` by tag), delete the image (by
   digest, every tag). Better than AWS's console, which can't retag.
5. Edit the repository's settings: tag mutability in its four forms with exclusion filters,
   scan on push, tags; encryption read-only (AWS's Edit). Fixes the "Mutable" badge.
6. Lifecycle rules shown as a readable list (priority, selection, count or age, action) beside
   the JSON, with AWS's test-then-apply flow: preview a draft, then "Apply as policy"; show when
   it last ran.
7. Repository pages split as AWS does (Images, Permissions, Lifecycle policy, Tags), instead of
   one long page.
8. Scan an image and show findings by severity (AWS, Harbor, Oracle), if the probe finds the
   release produces a status and findings.
9. The repositories list with image count and last push, a filter, and the CDK assets
   repository marked (new).
10. Push commands with copy buttons, and a pull command; checked by the probe against the
    instance's registry API (AWS's View push commands, LocalStack).

### Probe

Run 2026-12-19 on 1.0.1296 (the script below). Results:

- **The registry is the instance's endpoint:** GetAuthorizationToken's `proxyEndpoint` is
  `https://127.0.0.1:<port>`, the token's user is `AWS`, and `/v2/` answers 200; a manifest comes
  back as pushed. Repository URIs name the account's `dkr.ecr` host, which doesn't resolve
  (as the push commands already say).
- **Repositories:** tags, scan on push, KMS encryption, and `IMMUTABLE_WITH_EXCLUSION` with its
  `WILDCARD` filters round-trip; PutImageTagMutability and PutImageScanningConfiguration work.
  Name and duplicate errors as AWS.
- **Images:** pushing through the layer API works; DescribeImages has tags, digest, size,
  pushed time, `imageManifestMediaType`, `artifactMediaType`. BatchGetImage returns the
  manifest (config digest, layers with sizes); GetDownloadUrlForLayer's URL, on the instance,
  serves the config JSON (architecture, os, entrypoint, environment), but only with the
  instance's CA, which the app's renderer can't use.
- **Retag works without Docker** (BatchGetImage's manifest, PutImage under a new tag), and a new
  push moves a mutable tag. Removing an image's only tag leaves it untagged. An immutable tag
  can't be pushed again, but one matching an exclusion filter can.
- **Scanning:** StartImageScan leaves the image's scan `FAILED`, and a second one is refused with
  `LimitExceededException`: there are no findings to show.
- **Lifecycle policy:** put, get and preview (`IN_PROGRESS`, then `COMPLETE` with results);
  `lastEvaluatedAt` is the epoch until it runs. Repository policy put, get and delete work.
- **BatchDeleteImage** by tag removes one tag; a missing one comes back under `failures`.
  DeleteRepository refuses a non-empty repository without `force`.

What the probe should look for, from the model and AWS's docs:

- The repository URI's host and `GetAuthorizationToken`'s `proxyEndpoint`: AWS's
  `<account>.dkr.ecr.<region>.amazonaws.com`, or the instance's endpoint? The push commands
  assume the URI doesn't resolve and use the endpoint instead.
- Whether the instance serves Docker's registry API (`/v2/`, manifests by tag) with the token's
  `AWS` user and password, as the push commands assume; and whether a manifest pushed through
  `PutImage` comes back byte for byte.
- `GetDownloadUrlForLayer`: a URL reachable from the machine, serving the blob. An image page
  that shows the config (entrypoint, environment, platform) needs a way to read it.
- `DescribeImages`: size (AWS: the compressed layers), `imageManifestMediaType`,
  `artifactMediaType`, `imageStatus`, `lastRecordedPullTime`; paging with `maxResults`; the
  `tagStatus` filter.
- `PutImage`: the same manifest and tag again gives `ImageAlreadyExistsException`; a new
  manifest under an existing tag moves the tag in a mutable repository and is refused with
  `ImageTagAlreadyExistsException` in an immutable one, except for tags matching an exclusion.
- Retag: `BatchGetImage`'s manifest put under a new tag gives one digest with both tags.
- `BatchDeleteImage` by tag removes only that tag, and AWS deletes the image with its last tag:
  does the release keep an untagged image? A missing image comes back under `failures`.
- `CreateRepository` with `IMMUTABLE_WITH_EXCLUSION` and filters, KMS encryption and tags:
  are they kept and returned by `DescribeRepositories` and `ListTagsForResource`? Invalid names
  and duplicates refused as AWS documents.
- `PutImageTagMutability` and `PutImageScanningConfiguration` take effect.
- Scanning: does scan on push or `StartImageScan` move an image's scan status to `COMPLETE`,
  and does `DescribeImageScanFindings` return a result (even empty)? A second scan within 24
  hours: refused, as AWS limits it?
- The lifecycle policy preview: does it leave `IN_PROGRESS`, and do its results follow the
  rules? `lastEvaluatedAt` after a put. Whether the release ever runs a saved policy can't be
  seen in a short probe.
- Not-found errors after deletes: `RepositoryPolicyNotFoundException`,
  `LifecyclePolicyNotFoundException` (the console treats them as "none").
- `DeleteRepository` on a repository with images: `RepositoryNotEmptyException`; with `force`,
  deleted.

The probe script, to run again on a new release:

```sh
#!/usr/bin/env bash
# Probes ECR on a throwaway emulator: the core and common operations in a
# realistic order. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-ecr.sh
set -uo pipefail

r=probe/app
locked=probe/locked
tmp="$(mktemp -d)"
ecr() { aws ecr "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }
digest_of() { printf 'sha256:%s' "$(sha256sum "$1" | cut -d' ' -f1)"; }

# Uploads one blob through InitiateLayerUpload, UploadLayerPart, CompleteLayerUpload.
upload_blob() {
  local repo="$1" file="$2" upload size
  upload="$(aws ecr initiate-layer-upload --repository-name "$repo" --output json | jq -r .uploadId)"
  size="$(stat -c %s "$file")"
  ecr upload-layer-part --repository-name "$repo" --upload-id "$upload" \
    --part-first-byte 0 --part-last-byte "$((size - 1))" --layer-part-blob "fileb://$file"
  ecr complete-layer-upload --repository-name "$repo" --upload-id "$upload" \
    --layer-digests "$(digest_of "$file")"
}

# Writes a one-layer OCI image (an empty tar, and a config naming $1) and its manifest.
make_image() {
  local label="$1"
  head -c 1024 /dev/zero >"$tmp/layer.tar"
  printf '{"architecture":"amd64","os":"linux","config":{"Entrypoint":["/app"],"Env":["X=1"]},"rootfs":{"type":"layers","diff_ids":["%s"]},"history":[{"created_by":"%s"}]}' \
    "$(digest_of "$tmp/layer.tar")" "$label" >"$tmp/config.json"
  printf '{"schemaVersion":2,"mediaType":"application/vnd.oci.image.manifest.v1+json","config":{"mediaType":"application/vnd.oci.image.config.v1+json","digest":"%s","size":%s},"layers":[{"mediaType":"application/vnd.oci.image.layer.v1.tar","digest":"%s","size":%s}]}' \
    "$(digest_of "$tmp/config.json")" "$(stat -c %s "$tmp/config.json")" \
    "$(digest_of "$tmp/layer.tar")" "$(stat -c %s "$tmp/layer.tar")" >"$tmp/manifest.json"
}

# Pushes the image make_image wrote to $1 under tag $2, as Docker would through the API.
push_image() {
  local repo="$1" tag="$2"
  ecr batch-check-layer-availability --repository-name "$repo" \
    --layer-digests "$(digest_of "$tmp/config.json")" "$(digest_of "$tmp/layer.tar")" \
    --query 'layers[].[layerDigest,layerAvailability]'
  upload_blob "$repo" "$tmp/layer.tar"
  upload_blob "$repo" "$tmp/config.json"
  ecr put-image --repository-name "$repo" --image-tag "$tag" \
    --image-manifest "file://$tmp/manifest.json" \
    --image-manifest-media-type application/vnd.oci.image.manifest.v1+json
}

step "DescribeRegistry, GetAuthorizationToken"
ecr describe-registry
ecr get-authorization-token --query 'authorizationData[].[proxyEndpoint,expiresAt]'
token="$(aws ecr get-authorization-token --output json | jq -r '.authorizationData[0].authorizationToken')"
echo "token decodes to user: $(echo "$token" | base64 -d | cut -d: -f1)"
check "proxyEndpoint: the instance's endpoint, or a *.dkr.ecr.* host that doesn't resolve?"

step "CreateRepository: mutable with tags and scan on push; immutable with an exclusion"
ecr create-repository --repository-name "$r" --tags Key=env,Value=dev \
  --image-scanning-configuration scanOnPush=true
ecr create-repository --repository-name "$locked" \
  --image-tag-mutability IMMUTABLE_WITH_EXCLUSION \
  --image-tag-mutability-exclusion-filters filterType=WILDCARD,filter='latest*' \
  --encryption-configuration encryptionType=KMS
ecr create-repository --repository-name "$r"
check "a second CreateRepository of the same name: RepositoryAlreadyExistsException"
ecr create-repository --repository-name Bad_Name
check "an upper-case name: InvalidParameterException"

step "DescribeRepositories: all, one page of 1, by name, a missing name"
ecr describe-repositories --query 'repositories[].[repositoryName,repositoryUri,imageTagMutability,createdAt]'
ecr describe-repositories --max-results 1 --no-paginate --query '{names:repositories[].repositoryName,next:nextToken}'
ecr describe-repositories --repository-names "$locked"
check "repositoryUri's host; exclusion filters returned; KMS key ARN filled in by default?"
ecr describe-repositories --repository-names nope
check "a missing name: RepositoryNotFoundException"

step "ListTagsForResource, TagResource, UntagResource"
arn="$(aws ecr describe-repositories --repository-names "$r" --output json | jq -r '.repositories[0].repositoryArn')"
ecr list-tags-for-resource --resource-arn "$arn"
ecr tag-resource --resource-arn "$arn" --tags Key=team,Value=x
ecr untag-resource --resource-arn "$arn" --tag-keys env
ecr list-tags-for-resource --resource-arn "$arn"

step "Push an image as v1 through the layer API (BatchCheckLayerAvailability first)"
make_image one
push_image "$r" v1
check "BatchCheckLayerAvailability: UNAVAILABLE before the upload, AVAILABLE after?"
push_image "$r" v1 | tail -n 3
check "PutImage again with the same manifest and tag: ImageAlreadyExistsException"

step "DescribeImages: tags, digest, size, pushed time, media types, scan status"
ecr describe-images --repository-name "$r"
check "imageSizeInBytes (AWS: compressed layers), imageManifestMediaType, artifactMediaType"
check "imageScanStatus after a push to a scan-on-push repository: COMPLETE, IN_PROGRESS, absent?"

step "The Docker registry API on the instance's endpoint (what docker push and pull use)"
password="$(echo "$token" | base64 -d | cut -d: -f2-)"
curl -s -o /dev/null -w 'GET /v2/: %{http_code}\n' --cacert "$EMULATOR_CA" -u "AWS:$password" "$EMULATOR_ENDPOINT/v2/"
curl -s --cacert "$EMULATOR_CA" -u "AWS:$password" \
  -H 'Accept: application/vnd.oci.image.manifest.v1+json' "$EMULATOR_ENDPOINT/v2/$r/manifests/v1" | head -c 300
echo
check "the manifest comes back byte for byte as pushed, with a Docker-Content-Digest header"

step "BatchGetImage: the manifest by tag; GetDownloadUrlForLayer: the config blob"
ecr batch-get-image --repository-name "$r" --image-ids imageTag=v1 \
  --query 'images[].[imageId.imageDigest,imageManifestMediaType]'
config_digest="$(digest_of "$tmp/config.json")"
url="$(aws ecr get-download-url-for-layer --repository-name "$r" --layer-digest "$config_digest" --output json | jq -r .downloadUrl)"
echo "$url" | cut -c1-120
curl -s --cacert "$EMULATOR_CA" "$url" | head -c 200
echo
check "the download URL: reachable from here, and serving the config JSON? (an image page needs it)"

step "Retag without Docker: BatchGetImage's manifest, PutImage under latest"
aws ecr batch-get-image --repository-name "$r" --image-ids imageTag=v1 --output json |
  jq -r '.images[0].imageManifest' >"$tmp/got.json"
ecr put-image --repository-name "$r" --image-tag latest --image-manifest "file://$tmp/got.json"
ecr describe-images --repository-name "$r" --query 'imageDetails[].[imageDigest,imageTags]'
check "one digest with both v1 and latest"

step "A new image pushed as latest in a mutable repository moves the tag"
make_image two
push_image "$r" latest >/dev/null
ecr describe-images --repository-name "$r" --query 'imageDetails[].[imageDigest,imageTags]'
check "latest moved to the new digest; the old one keeps v1"

step "ListImages and DescribeImages filtered by tag status; paging"
make_image three
push_image "$r" scratch >/dev/null
ecr batch-delete-image --repository-name "$r" --image-ids imageTag=scratch
check "removing the only tag deletes the image (AWS); or does an untagged image stay?"
ecr list-images --repository-name "$r" --filter tagStatus=UNTAGGED
ecr describe-images --repository-name "$r" --filter tagStatus=TAGGED --query 'imageDetails[].imageTags'
ecr describe-images --repository-name "$r" --max-results 1 --no-paginate --query '{n:length(imageDetails),next:nextToken}'

step "Tag immutability with an exclusion"
make_image four
push_image "$locked" v1 >/dev/null
make_image five
push_image "$locked" v1
check "pushing v1 again to an immutable repository: ImageTagAlreadyExistsException"
push_image "$locked" latest >/dev/null
make_image six
push_image "$locked" latest
check "latest matches the exclusion filter, so it may move"

step "PutImageTagMutability, PutImageScanningConfiguration"
ecr put-image-tag-mutability --repository-name "$r" --image-tag-mutability IMMUTABLE
ecr put-image-scanning-configuration --repository-name "$r" --image-scanning-configuration scanOnPush=false
ecr describe-repositories --repository-names "$r" --query 'repositories[0].[imageTagMutability,imageScanningConfiguration]'
ecr put-image-tag-mutability --repository-name "$r" --image-tag-mutability MUTABLE

step "StartImageScan, DescribeImageScanFindings"
ecr start-image-scan --repository-name "$r" --image-id imageTag=v1
sleep 2
ecr describe-image-scan-findings --repository-name "$r" --image-id imageTag=v1
ecr start-image-scan --repository-name "$r" --image-id imageTag=v1
check "the scan's status moves to COMPLETE (with no findings for an empty layer?), or stays"
check "a second scan right away: LimitExceededException (AWS: once per image per 24 hours)?"

step "Lifecycle policy: put, get, preview until COMPLETE"
cat >"$tmp/lifecycle.json" <<'POLICY'
{"rules":[
 {"rulePriority":1,"description":"Keep one v image","selection":{"tagStatus":"tagged","tagPrefixList":["v"],"countType":"imageCountMoreThan","countNumber":1},"action":{"type":"expire"}},
 {"rulePriority":2,"description":"Untagged","selection":{"tagStatus":"untagged","countType":"sinceImagePushed","countUnit":"days","countNumber":1},"action":{"type":"expire"}}
]}
POLICY
ecr put-lifecycle-policy --repository-name "$r" --lifecycle-policy-text "file://$tmp/lifecycle.json"
ecr get-lifecycle-policy --repository-name "$r" --query '{lastEvaluatedAt:lastEvaluatedAt,text:lifecyclePolicyText}'
ecr start-lifecycle-policy-preview --repository-name "$r"
for _ in 1 2 3 4 5; do
  status="$(aws ecr get-lifecycle-policy-preview --repository-name "$r" --output json | jq -r .status)"
  echo "preview status: $status"
  [ "$status" = IN_PROGRESS ] || break
  sleep 1
done
ecr get-lifecycle-policy-preview --repository-name "$r" --query '{status:status,summary:summary,results:previewResults[].[imageTags,action.type,appliedRulePriority]}'
check "the preview's results follow the rules (rule 1 has nothing to expire with one v tag)"
ecr put-lifecycle-policy --repository-name "$r" --lifecycle-policy-text '{"rules":[]}'
check "an empty rules list: InvalidParameterException"

step "Repository policy: set, get, delete, get again"
acct="$(echo "$arn" | cut -d: -f5)"
ecr set-repository-policy --repository-name "$r" --policy-text \
  "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Sid\":\"Pull\",\"Effect\":\"Allow\",\"Principal\":{\"AWS\":\"arn:aws:iam::$acct:root\"},\"Action\":[\"ecr:BatchGetImage\"]}]}"
ecr get-repository-policy --repository-name "$r"
ecr delete-repository-policy --repository-name "$r"
ecr get-repository-policy --repository-name "$r"
check "after the delete: RepositoryPolicyNotFoundException"
ecr delete-lifecycle-policy --repository-name "$r"
ecr get-lifecycle-policy --repository-name "$r"
check "after the delete: LifecyclePolicyNotFoundException"

step "BatchDeleteImage: one tag of two, then a digest, then one that doesn't exist"
ecr batch-delete-image --repository-name "$r" --image-ids imageTag=v1
ecr describe-images --repository-name "$r" --query 'imageDetails[].[imageDigest,imageTags]'
d="$(aws ecr describe-images --repository-name "$r" --output json | jq -r '.imageDetails[0].imageDigest')"
ecr batch-delete-image --repository-name "$r" --image-ids "imageDigest=$d" imageTag=nope
check "the missing tag comes back under failures (ImageNotFound), not as an error"

step "DeleteRepository while not empty, then with force"
ecr delete-repository --repository-name "$locked"
check "RepositoryNotEmptyException"
ecr delete-repository --repository-name "$locked" --force --query 'repository.repositoryName'
ecr delete-repository --repository-name "$r" --force --query 'repository.repositoryName'
ecr describe-repositories --query 'repositories[].repositoryName'
rm -rf "$tmp"
```

## Plan

### Operations

- **Core:** DescribeRepositories, CreateRepository, DeleteRepository (Repositories);
  DescribeImages, BatchGetImage, BatchDeleteImage, PutImage (a repository's Images).
- **Common:** PutImageTagMutability (with exclusion filters), PutImageScanningConfiguration,
  ListTagsForResource, TagResource, UntagResource (Settings); GetLifecyclePolicy,
  PutLifecyclePolicy, DeleteLifecyclePolicy, StartLifecyclePolicyPreview,
  GetLifecyclePolicyPreview (Lifecycle policy); GetRepositoryPolicy, SetRepositoryPolicy,
  DeleteRepositoryPolicy (Permissions); the test-image push (as now).
- **Left out:** StartImageScan and its findings (the release fails every scan; the probe),
  GetDownloadUrlForLayer's config (the renderer can't reach the instance with its CA; an engine
  method would, to ask about), replication, pull-through cache, registry policy (rare locally).

### Workflows

- Use an image elsewhere: copy its URI with a tag, with its digest, a `docker pull` line, and the
  full digest (Images).
- See what a build produced: open an image: manifest media type, config digest, layers with
  sizes, platforms of an index (BatchGetImage).
- Tag without Docker: add a tag (BatchGetImage, then PutImage), remove one tag (BatchDeleteImage
  by tag), delete the image (by digest, every tag).
- Clean up: filter tagged or untagged; pick several and delete; delete every untagged image.
- Change settings: tag mutability in its four forms with exclusion filters, scan on push, tags.
- Lifecycle rules: a readable list beside the JSON; preview a draft, then Apply as policy; when
  it last ran.

### Layouts

A. **Tabs on a repository's page (recommended).** `/ecr` (Repositories) and `/ecr/$repository`
   with tabs Images, Settings, Lifecycle policy, Permissions, as AWS splits them; the push
   commands under Images. Resembles SQS's queue page (layout B there) and Secrets Manager.

```
ECR / probe/app                                         [Delete]
URI 000000000000.dkr.ecr.us-east-1.amazonaws.com/probe/app [copy]
[Images] [Settings] [Lifecycle policy] [Permissions]
  [All ▾ tagged/untagged]                [Delete untagged] [Delete selected] [Push test image]
  ☐ v1, latest  sha256:c0cc…  1.2 KB  pushed 11:56   [copy ▾] [Add tag] [⋯]
  ▸ manifest: OCI · config sha256:5804… · 1 layer, 1 KB
```

B. **Keep one long page, extended** with every section stacked. Least change, but long once a
   repository has a dozen images and two JSON editors.

### Decision

Layout A, Claude's call (delegated by Andrew, 2026-12-19). Image config (entrypoint,
environment) is left out: it needs an engine method that downloads a blob with the instance's
CA, a protocol change to ask Andrew about. No new term; `@aws-sdk/client-ecr` was already a dev
dependency.

## Build

Built 2026-12-19, layout A.

- `features/ecr/image-refs.ts`: the four tag mutabilities in words (the list no longer calls
  `IMMUTABLE_WITH_EXCLUSION` "Mutable"), exclusion filters, an image's references and pull
  commands by tag and digest, a manifest's config, layers and an index's platforms, the images
  filter, tag rules, and a lifecycle policy's rules in words.
- `api/ecr`: BatchGetImage for a manifest; add a tag (the manifest put again under it); remove
  one tag; delete several images (100 a call); PutImageTagMutability with exclusion filters;
  PutImageScanningConfiguration; repository tags.
- `repository-page.tsx`: tabs Images, Settings, Lifecycle policy, Permissions, and copy the URI.
  `images.tsx`: tagged or untagged filter, checkboxes, Delete selected, Delete untagged, Add a
  tag, remove a tag from its badge, copy the digest, and an opened image's references (copy) and
  manifest (media type, config, layers, platforms). `settings.tsx`: tag mutability with
  exclusion filters, scan on push, encryption (read-only), tags. `lifecycle-policy.tsx`: the
  draft's rules in words.
- Tests: `test/ecr-image-refs.test.ts`, `ecr-map.test.ts`. Smoke: add and remove a tag, open the
  image's manifest, turn scan on push on, see the rules in words.

Left for the next iteration:

- An image's config (entrypoint, environment): needs an engine method that reads a blob with the
  instance's CA (ask first).
- The repositories list's image counts and last push; the CDK assets repository marked.

## Iterations

- 2026-12-19: iteration 2 (layout A), after the probe. Claude's call (review delegated).
