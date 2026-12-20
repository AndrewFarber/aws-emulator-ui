# KeyValueStore console (`cloudfrontkeyvaluestore`)

Status: done (iteration 2)
Release: 1.0.1325 (researched and probed on 1.0.1296) · Category: Networking & Content Delivery ·
Custom console: Key value stores (`/cloudfront/kvs`: list, create with first keys, delete) and a
store's page (`/cloudfront/kvs/$store`: details with a size meter, associated functions, keys
with a filter, add, edit, delete, import and export, edit comment), in
`features/cloudfront-functions/` beside CloudFront's Functions pages

## Research

### Model

The service is CloudFront KeyValueStore's data plane: 6 operations, 6 implemented
(restJson1, API 2022-07-26). The model binds no model resources. Every operation takes the
store's ARN (`KvsARN`, 1 to 2048 characters) in its path.

- Key: `ListKeys` (paginated, `MaxResults` 1 to 50, default 10), `GetKey`, `PutKey`,
  `DeleteKey`, `UpdateKeys` (puts and deletes in one all-or-nothing change)
- KeyValueStore: `DescribeKeyValueStore` (item count, total size in bytes, created, last
  modified, status, failure reason, and the store's data-plane `ETag`)

Every write names the store's current version (`IfMatch`, from the data plane's
`DescribeKeyValueStore`) and answers the new `ETag` with `ItemCount` and `TotalSizeInBytes`.
A key is 1 to 1024 characters in the model; a value is a string marked `sensitive`. Errors:
`ConflictException` (409), `ValidationException`, `ResourceNotFoundException`,
`ServiceQuotaExceededException` (402), `AccessDeniedException`, `InternalServerException`.

The other half lives in CloudFront's model (`cloudfront`, 167 operations, 158 implemented), and
every one of its key value store operations is implemented:

- `CreateKeyValueStore`: `Name` (1 to 64 of `[a-zA-Z0-9-_]`), `Comment`, `Tags`, and
  `ImportSource` (`SourceType` `S3` and a `SourceARN`: the store's first keys, from a JSON file
  in S3). The store starts `PROVISIONING`.
- `DescribeKeyValueStore` (name, ID, ARN, comment, status, last modified, and a control-plane
  `ETag` that isn't the data plane's), `ListKeyValueStores` (paginated by `Marker`, with a
  `Status` filter), `UpdateKeyValueStore` (the comment only, with `IfMatch`),
  `DeleteKeyValueStore` (with `IfMatch`; `CannotDeleteEntityWhileInUse` while a function uses
  it).
- A function reads a store through its configuration's `KeyValueStoreAssociations`
  (`CreateFunction`, `UpdateFunction`; at most one store per function), and `TestFunction` runs
  it, so CloudFront's Functions console already associates and tests.

Resource types: `AWS::CloudFront::KeyValueStore` is created, as are `AWS::CloudFront::Function`
and every other `AWS::CloudFront::*` type the digest lists. No operation a console would want is
not implemented.

### Console before iteration 2

Two pages, built together with CloudFront's Functions pages: the files are
`features/cloudfront-functions/key-value-stores-page.tsx`, `key-value-store-page.tsx`,
`create-store-dialog.tsx`, `key-dialog.tsx`, `bulk-edit-dialog.tsx`, `store-select.tsx`, and
the calls in `api/cloudfront-functions/` (`keyValueStores` in `client.ts`, hooks in
`queries.ts`). The left panel lists it as its own service, "KeyValueStore", with one page, "Key
value stores"; the routes sit under `/cloudfront/kvs`.

What it does today:

- **Key value stores:** a table of name, status (a badge, polled every 2 seconds while one is
  `PROVISIONING`), comment and last modified; create (name and comment); delete (confirmed).
- **A store's page:** name, status and ARN; details (ID, comment, item count and total size
  from the data plane, last modified, a failure reason if any); a table of every key with its
  value (ListKeys, all pages); add a key, edit a value, delete a key; "Bulk edit" puts
  `key=value` lines and deletes key lines in one `UpdateKeys`. Each write reads the data-plane
  ETag first.
- **From a function:** the Functions pages choose a store in a select (`store-select.tsx`) and
  link back to it; a function's test reads the store's keys (the desktop smoke test checks it).

Missing or awkward, against the use cases below:

- **Which functions read the store isn't shown.** AWS's store page lists them; deleting a store
  that a function uses fails with `CannotDeleteEntityWhileInUse`, and the page only says so in
  the confirm dialog, with no link to the function or way to disassociate.
- **Values are shown raw.** A JSON value (feature flags, redirect maps) isn't formatted; long
  values wrap in the table; there is no copy button for a key, value or the store's ARN or ID.
- **No search or filter over keys**, and every key loads at once, 10 per call (the default
  `MaxResults`); a full 5 MB store is thousands of keys.
- **Bulk edit can't round-trip.** `key=value` lines trim values and can't hold a newline or a
  value starting with spaces; there's no way to paste or export the JSON format AWS imports
  (`{"data":[{"key":…,"value":…}]}`), which is also what the CDK's `ImportSource` takes.
- **No limits in the forms.** A key over 512 bytes or a value over 1 KB, or more than 50 keys
  in one bulk edit, is only refused (if at all) by the instance; the dialogs don't say so.
- **Create can't seed.** No initial keys (AWS imports them from an S3 file; locally a pasted
  JSON document would do), and the comment can't be changed afterwards (`UpdateKeyValueStore`
  is unused).
- **No per-key size**, and the store's size isn't put against the 5 MB limit.
- The list shows no ID or key count; the store's page doesn't show its created time (the data
  plane returns it).
- Its code lives in another service's folder (`cloudfront-functions`), so this console has no
  folder of its own under `features/` or `api/`.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies, gathered 2026-12-18:
GitHub code search counts, the developer guide, AWS's code library, and what the CDK's L2
construct does.

| Search (GitHub code search, 2026-12-18) | Count |
| --- | --- |
| `"AWS::CloudFront::KeyValueStore"` (any language) | 703 |
| `"cloudfront.KeyValueStore"` TypeScript (the CDK construct) | 334 |
| `"client-cloudfront-keyvaluestore"` TypeScript | 166 |
| `"DescribeKeyValueStoreCommand"` TypeScript (both planes) | 136 |
| `"CreateKeyValueStoreCommand"` TypeScript | 42 |
| `"ListKeyValueStoresCommand"` TypeScript | 28 |
| `"DeleteKeyValueStoreCommand"` TypeScript | 27 |
| `"UpdateKeyValueStoreCommand"` TypeScript | 23 |

TypeScript counts `"<Op>Command"` with `"client-cloudfront-keyvaluestore"`; Python counts
`"<op>("` with `"cloudfront-keyvaluestore"`:

| Data-plane operation | TypeScript | Python |
| --- | --- | --- |
| DescribeKeyValueStore | 93 | 102 |
| PutKey | 54 | 72 |
| GetKey | 48 | 69 |
| UpdateKeys | 35 | 44 |
| DeleteKey | 29 | 31 |
| ListKeys | 23 | 26 |

Python's `create_key_value_store(` counts 164. Counts are GitHub's estimates, with forks,
vendored SDK code and tests; everything here is small next to S3's tens of thousands, and
`"cloudfront-keyvaluestore"` alone counts 2,488 in Python, likely mostly vendored botocore.

- **Stores come from infrastructure as code.** The resource type and the CDK construct far
  outnumber `CreateKeyValueStoreCommand`. The CDK's `cloudfront.KeyValueStore` takes a name,
  a comment and a `source`: `ImportSource.fromAsset` (a local file, uploaded to S3),
  `fromBucket` (an object in a bucket) or `fromInline` (a string); a `cloudfront.Function`
  reads it through its `keyValueStore` prop, with runtime `JS_2_0`.
  [KeyValueStore](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_cloudfront.KeyValueStore.html),
  [ImportSource](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_cloudfront.ImportSource.html)
- **Keys change from code.** PutKey, GetKey and UpdateKeys lead the data plane: deploy
  pipelines and apps write flags and redirects, and read them back.
- **AWS's code library** has no SDK example for either plane; its CloudFront Functions examples
  read a store from function code ("Use key-value pairs", "Rewrite a request URI", "Validate a
  simple token", "KeyValueStore read-through config").
  [cloudfront_code_examples](https://docs.aws.amazon.com/code-library/latest/ug/cloudfront_code_examples.html)
- **The developer guide** walks through create (optionally importing from S3), associate with a
  function, edit key value pairs, get a reference (ListKeyValueStores, then the data plane's
  DescribeKeyValueStore for the ETag), and delete (disassociate first).

Tiers:

- **Core:** ListKeyValueStores, DescribeKeyValueStore (both planes), ListKeys, PutKey,
  DeleteKey, CreateKeyValueStore. What every person who opens a store does: see it, read its
  keys, change one.
- **Common:** UpdateKeys (bulk changes, seeding), DeleteKeyValueStore, GetKey (one key, by
  name), CreateKeyValueStore's `ImportSource` (what the CDK's `source` uses), and CloudFront's
  `ListFunctions` and `UpdateFunction` for which function reads the store.
- **Rare or production-only:** UpdateKeyValueStore (the comment only), `Tags` on create,
  ListKeyValueStores' `Status` filter. Propagation to edge locations, SigV4A and STS session
  token versions, quotas and CloudTrail data events mean nothing on a local instance.

### Use cases

For a person running the emulator locally, most frequent first:

1. See what a stack put in a store: a CDK `KeyValueStore` with a `source`, or keys a deploy
   script wrote; find a key, read its value (often JSON), see the item count and size.
2. Change a key to change what a function does: flip a feature flag, add a redirect, change an
   allowed token, then test the function and watch the result.
3. Seed test data: paste many keys at once, in the JSON format AWS imports, or as lines.
4. Follow the wiring: which functions read this store, and from a function, which store (and
   from there, which distribution runs the function).
5. Reset state: delete some keys or every key; delete the store after removing it from its
   functions.
6. Take data out: copy a value, the store's ARN or ID (function code may name the ID in
   `cf.kvs(id)`), or export every key as a JSON file for a fixture or `ImportSource.fromAsset`.
7. Create a store by hand while writing a function, optionally with its first keys.
8. See why a store failed: its status and failure reason after a bad import.

### How AWS presents it

Researched 2026-12-18 from the CloudFront developer guide and AWS's launch post; items marked
(unverified) come from general knowledge of the console, not from a page read.

- **Where:** not a page of its own; the **Functions** page's **KeyValueStores** tab. List
  columns aren't described (unverified: name, status, last modified).
  [kvs-with-functions-kvp](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/kvs-with-functions-kvp.md)
- **Create KeyValueStore:** name, optional description, and an optional **S3 URI** of a JSON
  file to import; blank means "enter pairs manually". Statuses: Provisioning, Ready, Import
  failed (bad format, or over the size limit). Import happens only at creation.
  [kvs-with-functions-create](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/kvs-with-functions-create.html)
- **The import file:** UTF-8 JSON, `{"data":[{"key":"k1","value":"v"}, …]}`, no duplicate
  keys; file up to 5 MB, key up to 512 characters, value up to 1024.
  [kvs-with-functions-create-s3-kvp](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/kvs-with-functions-create-s3-kvp.md)
- **A store's page:** ID and ARN; a **Key value pairs** section whose **Edit** turns the table
  editable: **Add pair**, delete a pair, change a value, then **Save changes** (one change for
  the lot); an **Associated functions** section, where a store can also be associated.
  [kvs-with-functions-create](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/kvs-with-functions-create.html),
  [kvs-with-functions-edit](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/kvs-with-functions-edit.html)
- **Association, from a function's page:** an **Associate KeyValueStore** section with
  "Associate existing KeyValueStore" and "Update associated KeyValueStore"; it applies at once,
  without saving the function. Changing keys needs no republish. A store's page lists every
  function that uses it.
  [kvs-with-functions-associate](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/kvs-with-functions-associate.html)
- **Delete:** disassociate it from every function first (on each function's page), then select
  the store on the tab and **Delete**.
  [kvs-with-functions-delete](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/kvs-with-functions-delete.md)
- **Quotas:** key 512 bytes, value 1 KB, 50 keys or 3 MB per update request, 5 MB per store,
  100 functions per store, 1 store per function, 200 stores per account.
  [cloudfront-limits](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.md)
- **Values** may be a string, a byte-encoded string or JSON; function code reads them with
  `cf.kvs()` then `get(key, {format: "string" | "json" | "bytes"})`, `exists(key)` and
  `meta()` (key count, created, last synced). `get` fails for a missing key.
  [kvs-with-functions](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/kvs-with-functions.md),
  [functions-custom-methods](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/functions-custom-methods.md)
- **AWS's own use cases:** URL rewrites and redirects, A/B testing and feature flags, access
  authorization.
  [launch post](https://aws.amazon.com/blogs/aws/introducing-amazon-cloudfront-keyvaluestore-a-low-latency-datastore-for-cloudfront-functions/)

### How others present it

Neither Google Cloud nor Azure has a key value store that edge functions read; the closest are
Cloudflare Workers KV and Azure App Configuration (a key-value store apps read for settings and
feature flags). This search was cut short: the session's web search budget ran out after the
first search, so only pages whose addresses were already known were read.

- **Cloudflare Workers KV dashboard:** a namespace's **KV Pairs** tab, with a key and a value
  field and **Add entry** above the list; the namespace is bound to a Worker from the Worker's
  **Settings > Bindings**, not from the namespace. Worth taking: adding a key inline on the
  list, without a dialog. Search by prefix and editing in place (unverified, not on the pages
  read).
  [get-started](https://developers.cloudflare.com/kv/get-started/),
  [kv-namespaces](https://developers.cloudflare.com/kv/concepts/kv-namespaces/)
- **Azure App Configuration:** a **Configuration explorer** whose create form has key, value,
  label and content type; **Import/export** reads or writes JSON, YAML or properties files,
  flattening nested JSON into keys with a chosen separator, adding a prefix, and a **Strict**
  mode that deletes keys missing from the file; export filters by key and strips a prefix.
  Worth taking: import and export as files; strict import as "replace every key"; a content
  type that says a value is JSON. Revision history and compare (unverified).
  [quickstart](https://learn.microsoft.com/azure/azure-app-configuration/quickstart-azure-app-configuration-create),
  [import-export](https://learn.microsoft.com/azure/azure-app-configuration/howto-import-export-data)
- **Local tools:** none read. LocalStack's resource browser and Fastly's KV store UI weren't
  reached (unverified).

Ideas ranked for a person running the emulator locally:

1. Show which functions read the store, each linking to its page, with "Test" one click away,
   so changing a key and seeing its effect is one round trip (AWS's Associated functions, and
   the Functions console's test).
2. Show values readably: JSON formatted, long values cut with an expand, a copy button per key
   and value, and copy buttons for the store's ARN and ID (AWS's details, made local).
3. Filter keys by text or prefix, and load them 50 per call (Cloudflare's list, unverified
   search).
4. Import and export the JSON format AWS imports: paste or choose a file, see what it will put,
   change and delete, then apply in `UpdateKeys` batches of 50; "replace every key" as a strict
   option; export every key to a file (Azure's import/export, AWS's file format).
5. Edit like AWS: an editable table with add, change and delete rows, saved as one change; or
   add a key inline on the list (AWS's Edit mode, Cloudflare's Add entry).
6. Say the limits where they bite: 512-byte keys, 1 KB values, a size meter against 5 MB, and
   50 keys per change (AWS's quotas).
7. Create with first keys (pasted JSON, then `UpdateKeys`) and edit the comment
   (`UpdateKeyValueStore`).
8. On delete, name the functions still using the store and offer to remove it from them first,
   so delete doesn't fail on `CannotDeleteEntityWhileInUse` (AWS's delete steps, in one place).

### Probe

Run 2026-12-19 on 1.0.1296. The script below ran the control plane; its data-plane steps failed
in the aws CLI, whose endpoint rules put the account in front of the host
(`000000000000.127.0.0.1`), so they ran again through curl's own SigV4 (the second script).

- **Control plane:** a new store is `READY` within a second; the `Status` filter works;
  UpdateKeyValueStore changes the comment and refuses a stale ETag (`PreconditionFailed`).
  DeleteKeyValueStore while a function uses it fails with `CannotDeleteEntityWhileInUse`;
  after, `EntityNotFound`.
- **ImportSource is not implemented:** CreateKeyValueStore with an S3 source answers
  `NotImplemented` ("the source object …"). A console seeds a store with UpdateKeys instead.
- **Data plane:** the ETag comes in a response header; every write needs it (`ValidationException`
  without, `ConflictException` when stale). GetKey on a missing key: `ResourceNotFoundException`.
  DeleteKey on a missing key succeeds and changes nothing; so does a delete of a missing key in
  UpdateKeys.
- **Size:** `TotalSizeInBytes` counts key plus value bytes (`key1`/`value1`: 10; AWS's example
  says 11).
- **No limits enforced:** a 513-byte key, a 1025-byte value and 51 puts in one UpdateKeys were all
  accepted. A console has to check AWS's quotas itself, or code tested here fails on AWS.
- **ListKeys:** sorted by key; 10 a page by default, `NextToken` to go on; `MaxResults` 51 answers
  an empty page (not an error), so never ask for more than 50.
- **TestFunction** reads the store (a missing key fails the function with "the key value store
  holds no value for the key 'flags'"), and a changed key is read without republishing.

The data-plane script, run the same way:

```sh
#!/usr/bin/env bash
# The data plane of CloudFront KeyValueStore through curl's SigV4 (the aws CLI's
# endpoint rules put the account in front of the instance's host). Run with
# with-emulator.sh, like the main probe.
set -uo pipefail
key="$(aws configure get aws_access_key_id)"
secret="$(aws configure get aws_secret_access_key)"
step() { printf '\n== %s\n' "$*"; }
kv() { # method path [body] [if-match]
  local args=(-s --cacert "$EMULATOR_CA" --aws-sigv4 "aws:amz:us-east-1:cloudfront-keyvaluestore" \
    --user "$key:$secret" -X "$1" -H 'content-type: application/json' -w ' HTTP %{http_code}\n')
  [[ -n "${4:-}" ]] && args+=(-H "If-Match: $4")
  [[ -n "${3:-}" ]] && args+=(--data "$3")
  curl "${args[@]}" "$EMULATOR_ENDPOINT$2"
}
etag() { curl -s -o /dev/null -D - --cacert "$EMULATOR_CA" --aws-sigv4 "aws:amz:us-east-1:cloudfront-keyvaluestore" --user "$key:$secret" "$EMULATOR_ENDPOINT/key-value-stores/$enc" | tr -d "\r" | awk -F": " "tolower(\$1)==\"etag\"{print \$2}"; }
arn="$(aws cloudfront create-key-value-store --name probe-data --output json | jq -r .KeyValueStore.ARN)"
enc="$(jq -rn --arg a "$arn" '$a|@uri')"
for _ in 1 2 3 4 5 6 7 8 9 10; do
  s="$(aws cloudfront describe-key-value-store --name probe-data --query KeyValueStore.Status --output text)"
  [[ "$s" == READY ]] && break; sleep 1
done
echo "status $s"
step "Describe (empty)"; kv GET "/key-value-stores/$enc"
step "PutKey key1=value1 with the data ETag"; kv PUT "/key-value-stores/$enc/keys/key1" '{"Value":"value1"}' "$(etag)"
step "PutKey with a stale ETag"; kv PUT "/key-value-stores/$enc/keys/key2" '{"Value":"x"}' "stale-etag"
step "PutKey with no If-Match"; kv PUT "/key-value-stores/$enc/keys/key2" '{"Value":"x"}'
step "GetKey key1, GetKey missing"; kv GET "/key-value-stores/$enc/keys/key1"; kv GET "/key-value-stores/$enc/keys/missing"
step "513-byte key, 1025-byte value"
k513="$(printf 'k%.0s' $(seq 513))"; v1025="$(printf 'v%.0s' $(seq 1025))"
kv PUT "/key-value-stores/$enc/keys/$k513" '{"Value":"x"}' "$(etag)"
kv PUT "/key-value-stores/$enc/keys/big" "{\"Value\":\"$v1025\"}" "$(etag)"
step "UpdateKeys 50 puts, then 51"
puts50="$(jq -cn '[range(50)|{Key:("p\(.)"),Value:"x"}]')"; puts51="$(jq -cn '[range(51)|{Key:("q\(.)"),Value:"x"}]')"
kv POST "/key-value-stores/$enc/keys" "{\"Puts\":$puts50}" "$(etag)"
kv POST "/key-value-stores/$enc/keys" "{\"Puts\":$puts51}" "$(etag)"
step "UpdateKeys all-or-nothing: a put of 'atomic' and a delete of a missing key"
kv POST "/key-value-stores/$enc/keys" '{"Puts":[{"Key":"atomic","Value":"1"}],"Deletes":[{"Key":"never"}]}' "$(etag)"
kv GET "/key-value-stores/$enc/keys/atomic"
step "ListKeys default, MaxResults 5 and the next page, MaxResults 51"
kv GET "/key-value-stores/$enc/keys" | sed 's/ HTTP.*//' | jq -c '{n:(.Items|length),first:(.Items[0].Key),next:.NextToken}'
p1="$(kv GET "/key-value-stores/$enc/keys?MaxResults=5" | sed 's/ HTTP.*//')"; echo "$p1" | jq -c '{keys:[.Items[].Key],next:.NextToken}'
tok="$(echo "$p1" | jq -r '.NextToken // empty | @uri')"
kv GET "/key-value-stores/$enc/keys?MaxResults=5&NextToken=$tok" | sed 's/ HTTP.*//' | jq -c '{keys:[.Items[].Key],next:.NextToken}'
kv GET "/key-value-stores/$enc/keys?MaxResults=51" | sed 's/ HTTP.*//' | jq -c '{n:(.Items|length)}' 
step "Describe after writes (ItemCount, TotalSizeInBytes)"; kv GET "/key-value-stores/$enc"
step "DeleteKey key1, then a missing key"; kv DELETE "/key-value-stores/$enc/keys/key1" "" "$(etag)"; kv DELETE "/key-value-stores/$enc/keys/never" "" "$(etag)"
```

What the probe should look for, from the model and AWS's docs:

- A new store goes `PROVISIONING` to `READY` (how long, and whether it ever stays
  `PROVISIONING`); `ListKeyValueStores` filters by `Status`.
- The control plane's and the data plane's `ETag`s differ, and each plane refuses the other's
  (control: `PreconditionFailed` or `InvalidIfMatchVersion`; data: `ConflictException`, which
  AWS describes only as "Resource is not in expected state").
- Every data-plane write answers a new `ETag`, `ItemCount` and `TotalSizeInBytes`; how the
  size is counted (AWS's example: one key `key1` with `value1` is 11 bytes).
- Limits: a 513-byte key, a 1025-byte value, 51 puts in one `UpdateKeys`, a store over 5 MB.
  AWS refuses each; the release may not, and a console then has to check them itself.
- `UpdateKeys` is all-or-nothing: with one bad item nothing changes; a put and a delete of the
  same key in one change.
- `ListKeys` pages by `MaxResults` (default 10, at most 50) and `NextToken`, and in what order.
- `GetKey` and `DeleteKey` on a missing key (`ResourceNotFoundException` on AWS for `GetKey`;
  `DeleteKey` undocumented).
- `CreateKeyValueStore` with `ImportSource` from an object in the instance's own S3: the keys
  arrive; a file with duplicate keys ends in a failed status with a `FailureReason`.
- `UpdateKeyValueStore` changes the comment.
- A function associated with the store reads a key in `TestFunction`, and sees a changed value
  without being republished.
- `DeleteKeyValueStore` while a function uses it fails with `CannotDeleteEntityWhileInUse`;
  after disassociating, it succeeds, and the data plane then answers
  `ResourceNotFoundException`.
- The aws CLI may sign `cloudfront-keyvaluestore` with SigV4A from its endpoint rules, which the
  emulator refuses (the engine signs with SigV4; `calls.test.ts`). If the data-plane steps fail
  with a signing error, that is the CLI, not the release: note it and run those steps through
  the engine's own calls instead.

The probe script, to run with
`.claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-cloudfrontkeyvaluestore.sh`:

```sh
#!/usr/bin/env bash
# Probes CloudFront KeyValueStore on a throwaway emulator: the control plane
# (cloudfront) and the data plane (cloudfront-keyvaluestore), the core and
# common operations in a realistic order. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 \
#     bash probe-cloudfrontkeyvaluestore.sh
set -uo pipefail

name=probe-kvs
tmp="$(mktemp -d)"
cf() { aws cloudfront "$@" --output json 2>&1; }
kvs() { aws cloudfront-keyvaluestore "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }
# A store's field from the control plane, its two ETags, and a function's ETag.
store() { aws cloudfront describe-key-value-store --name "$1" --output json | jq -r "$2"; }
cf_etag() { store "$1" .ETag; }
kvs_etag() {
  aws cloudfront-keyvaluestore describe-key-value-store --kvs-arn "$1" --output json | jq -r .ETag
}
fn_etag() { aws cloudfront describe-function --name "$1" --output json | jq -r .ETag; }

step "CreateKeyValueStore, then wait for READY"
cf create-key-value-store --name "$name" --comment "probe store"
for _ in $(seq 1 30); do
  status="$(store "$name" .KeyValueStore.Status)"
  [ "$status" = READY ] && break
  sleep 1
done
echo "status: $status"
[ "$status" = READY ] || check "store not READY after 30 s (status $status)"
arn="$(store "$name" .KeyValueStore.ARN)"
id="$(store "$name" .KeyValueStore.Id)"
echo "arn: $arn id: $id"

step "ListKeyValueStores, all and with the Status filter"
cf list-key-value-stores --query 'KeyValueStoreList.Items[].[Name,Status,Comment]'
cf list-key-value-stores --status READY --query 'KeyValueStoreList.Items[].Name'
cf list-key-value-stores --status PROVISIONING --query 'KeyValueStoreList.Items[].Name'

step "Control plane DescribeKeyValueStore, then UpdateKeyValueStore (comment)"
cfetag="$(cf_etag "$name")"
echo "control-plane etag: $cfetag"
cf update-key-value-store --name "$name" --comment "changed" --if-match "$cfetag"
cf update-key-value-store --name "$name" --comment "stale" --if-match "$cfetag"
check "the second update used a stale ETag; AWS refuses it (PreconditionFailed)"
cf describe-key-value-store --name "$name" --query 'KeyValueStore.Comment'

step "Data plane DescribeKeyValueStore (empty store)"
out="$(kvs describe-key-value-store --kvs-arn "$arn")"
echo "$out"
if echo "$out" | grep -qi "sigv4a\|crt\|signature"; then
  check "the CLI's data-plane signing failed; see the notes"
fi
etag="$(echo "$out" | jq -r .ETag 2>/dev/null)"
[ "$etag" != "$cfetag" ] || check "both planes returned the same ETag; AWS's differ"

step "PutKey, with the data plane's ETag; then with the control plane's"
kvs put-key --kvs-arn "$arn" --if-match "$etag" --key key1 --value value1
check "AWS's example counts key1=value1 as TotalSizeInBytes 11"
kvs put-key --kvs-arn "$arn" --if-match "$cfetag" --key key2 --value value2
check "PutKey with the control plane's ETag: AWS answers ConflictException"
etag="$(kvs_etag "$arn")"
kvs put-key --kvs-arn "$arn" --if-match "$etag" --key key1 --value value1
check "PutKey with a now-stale ETag (just used): AWS answers ConflictException"

step "PutKey with a JSON value, then GetKey"
etag="$(kvs_etag "$arn")"
kvs put-key --kvs-arn "$arn" --if-match "$etag" --key flags --value '{"beta":true,"pct":20}'
kvs get-key --kvs-arn "$arn" --key flags
kvs get-key --kvs-arn "$arn" --key missing
check "GetKey on a missing key: AWS answers ResourceNotFoundException"

step "Limits: a 513-byte key, a 1025-byte value"
etag="$(kvs_etag "$arn")"
long_key="$(head -c 513 /dev/zero | tr '\0' k)"
kvs put-key --kvs-arn "$arn" --if-match "$etag" --key "$long_key" --value v
check "a 513-byte key: AWS's quota is 512 bytes (the model allows 1024)"
etag="$(kvs_etag "$arn")"
long_value="$(head -c 1025 /dev/zero | tr '\0' v)"
kvs put-key --kvs-arn "$arn" --if-match "$etag" --key big --value "$long_value"
check "a 1025-byte value: AWS's quota is 1 KB"

step "UpdateKeys: 50 puts, then 51 (AWS: at most 50 keys per request)"
jq -n '[range(1; 51) | {Key: "bulk\(.)", Value: "v\(.)"}]' >"$tmp/puts50.json"
jq -n '[range(51; 102) | {Key: "bulk\(.)", Value: "v\(.)"}]' >"$tmp/puts51.json"
etag="$(kvs_etag "$arn")"
kvs update-keys --kvs-arn "$arn" --if-match "$etag" --puts "file://$tmp/puts50.json"
etag="$(kvs_etag "$arn")"
kvs update-keys --kvs-arn "$arn" --if-match "$etag" --puts "file://$tmp/puts51.json"
check "51 puts in one UpdateKeys: AWS refuses; did the release? did any key land?"

step "UpdateKeys is all-or-nothing: a good put with a bad delete; put and delete one key"
etag="$(kvs_etag "$arn")"
kvs update-keys --kvs-arn "$arn" --if-match "$etag" \
  --puts '[{"Key":"atomic","Value":"x"}]' --deletes '[{"Key":"never-existed"}]'
kvs get-key --kvs-arn "$arn" --key atomic
check "if the delete failed, 'atomic' must not exist"
etag="$(kvs_etag "$arn")"
kvs update-keys --kvs-arn "$arn" --if-match "$etag" \
  --puts '[{"Key":"same","Value":"x"}]' --deletes '[{"Key":"same"}]'
check "a put and a delete of one key in one change: undocumented on AWS"

step "ListKeys: default page, MaxResults 5 with NextToken, MaxResults 51, order"
aws cloudfront-keyvaluestore list-keys --kvs-arn "$arn" --no-paginate --output json |
  jq '{count: (.Items | length), first: [.Items[:5][].Key], NextToken}'
check "the default page is 10 keys on AWS"
page1="$(aws cloudfront-keyvaluestore list-keys --kvs-arn "$arn" --max-results 5 \
  --no-paginate --output json)"
echo "$page1" | jq '{keys: [.Items[].Key], NextToken}'
token="$(echo "$page1" | jq -r .NextToken)"
if [ "$token" != null ]; then
  aws cloudfront-keyvaluestore list-keys --kvs-arn "$arn" --max-results 5 \
    --next-token "$token" --no-paginate --output json | jq '{keys: [.Items[].Key], NextToken}'
else
  check "no NextToken at MaxResults 5"
fi
kvs list-keys --kvs-arn "$arn" --max-results 51 --no-paginate
check "MaxResults 51: the model's range is 1 to 50"

step "Data plane DescribeKeyValueStore after the writes"
kvs describe-key-value-store --kvs-arn "$arn"

step "DeleteKey, and DeleteKey on a missing key"
etag="$(kvs_etag "$arn")"
kvs delete-key --kvs-arn "$arn" --if-match "$etag" --key key1
etag="$(kvs_etag "$arn")"
kvs delete-key --kvs-arn "$arn" --if-match "$etag" --key never-existed
check "DeleteKey on a missing key: undocumented; note what the release answers"

step "CreateKeyValueStore with ImportSource from the instance's own S3"
aws s3api create-bucket --bucket probe-kvs-import >/dev/null 2>&1
printf '{"data":[{"key":"imported1","value":"a"},{"key":"imported2","value":"{\\"x\\":1}"}]}' \
  >"$tmp/good.json"
printf '{"data":[{"key":"dup","value":"a"},{"key":"dup","value":"b"}]}' >"$tmp/dup.json"
for f in good dup; do
  aws s3api put-object --bucket probe-kvs-import --key "$f.json" --body "$tmp/$f.json" >/dev/null
done
cf create-key-value-store --name probe-import \
  --import-source SourceType=S3,SourceARN=arn:aws:s3:::probe-kvs-import/good.json
cf create-key-value-store --name probe-dup \
  --import-source SourceType=S3,SourceARN=arn:aws:s3:::probe-kvs-import/dup.json
sleep 5
cf list-key-value-stores --query 'KeyValueStoreList.Items[].[Name,Status]'
iarn="$(store probe-import .KeyValueStore.ARN)"
kvs list-keys --kvs-arn "$iarn" --query 'Items'
check "probe-import holds imported1 and imported2"
darn="$(store probe-dup .KeyValueStore.ARN)"
kvs describe-key-value-store --kvs-arn "$darn"
check "probe-dup: AWS ends an import with duplicate keys as failed, with a FailureReason"

step "A cloudfront-js-2.0 function reads the store in TestFunction"
cat >"$tmp/fn.js" <<'EOF'
import cf from 'cloudfront';
const kvs = cf.kvs();
async function handler(event) {
  const flags = await kvs.get('flags', { format: 'json' });
  event.request.headers['x-beta'] = { value: String(flags.beta) };
  return event.request;
}
EOF
cat >"$tmp/event.json" <<'EOF'
{"version":"1.0","context":{"eventType":"viewer-request"},"viewer":{"ip":"198.51.100.1"},
 "request":{"method":"GET","uri":"/","headers":{},"cookies":{},"querystring":{}}}
EOF
config="$(jq -n --arg arn "$arn" '{Comment: "probe", Runtime: "cloudfront-js-2.0",
  KeyValueStoreAssociations: {Quantity: 1, Items: [{KeyValueStoreARN: $arn}]}}')"
cf create-function --name probe-fn --function-config "$config" \
  --function-code "fileb://$tmp/fn.js" \
  --query 'FunctionSummary.FunctionConfig.KeyValueStoreAssociations'
fetag="$(fn_etag probe-fn)"
cf test-function --name probe-fn --if-match "$fetag" --event-object "fileb://$tmp/event.json" \
  --query 'TestResult.[FunctionOutput,FunctionErrorMessage]'
check "the output's request has x-beta: true"
cf list-functions \
  --query 'FunctionList.Items[].[Name,FunctionConfig.KeyValueStoreAssociations.Items[0]]'

step "Change the key; the function sees it without being republished"
etag="$(kvs_etag "$arn")"
kvs put-key --kvs-arn "$arn" --if-match "$etag" --key flags --value '{"beta":false}' >/dev/null
fetag="$(fn_etag probe-fn)"
cf test-function --name probe-fn --if-match "$fetag" --event-object "fileb://$tmp/event.json" \
  --query 'TestResult.FunctionOutput'
check "the output's request now has x-beta: false"

step "DeleteKeyValueStore while a function uses it (AWS: CannotDeleteEntityWhileInUse)"
cfetag="$(cf_etag "$name")"
cf delete-key-value-store --name "$name" --if-match "$cfetag"

step "Disassociate (UpdateFunction without the association), delete the function and stores"
fetag="$(fn_etag probe-fn)"
cf update-function --name probe-fn --if-match "$fetag" \
  --function-config '{"Comment":"probe","Runtime":"cloudfront-js-2.0"}' \
  --function-code "fileb://$tmp/fn.js" --query 'FunctionSummary.FunctionConfig'
fetag="$(fn_etag probe-fn)"
cf delete-function --name probe-fn --if-match "$fetag"
for s in "$name" probe-import probe-dup; do
  cf delete-key-value-store --name "$s" --if-match "$(cf_etag "$s")"
done
cf list-key-value-stores --query 'KeyValueStoreList.Items[].Name'
cf describe-key-value-store --name "$name"
check "a deleted store: the control plane answers EntityNotFound"
kvs describe-key-value-store --kvs-arn "$arn"
check "a deleted store: the data plane answers ResourceNotFoundException"
rm -rf "$tmp"
```

## Plan

### Operations

- **Core:** CloudFront's ListKeyValueStores, DescribeKeyValueStore, CreateKeyValueStore; the data
  plane's DescribeKeyValueStore, ListKeys (50 a page), PutKey, DeleteKey. On the list and the
  store's page.
- **Common:** UpdateKeys (bulk edit, import, create with first keys, in changes of at most 50),
  DeleteKeyValueStore, UpdateKeyValueStore (the comment), CloudFront's ListFunctions (which
  functions read the store).
- **Left out:** CreateKeyValueStore's `ImportSource` (not implemented; the probe), tags on create
  and the `Status` filter (rare), GetKey (the list already has every value).

### Workflows

- See what a stack put in a store: open it, filter keys by text, read JSON values formatted,
  copy a key, a value, the store's ID or ARN (ListKeys, DescribeKeyValueStore).
- Change a key and watch a function: edit it, then open a function that reads the store (listed
  on the store's page) and test it (PutKey; the Functions console's TestFunction).
- Seed or replace data: Import pastes AWS's import format (`{"data":[{"key","value"}]}`) or
  `key=value` lines, shows what it will put, optionally deletes every key not in it, and applies
  it 50 keys a change (UpdateKeys). Export copies every key in AWS's format.
- Create a store with first keys: the same paste in the create dialog; the console waits for
  READY, then puts them.
- Delete a store: the dialog names the functions still reading it, each a link; CloudFront
  refuses until none does.
- AWS's quotas checked in the forms, since the release doesn't: keys up to 512 bytes, values up
  to 1 KB, the store's size against 5 MB.

### Layouts

A. **Keep the list and the store's page, extended (recommended).** `/cloudfront/kvs` and
   `/cloudfront/kvs/$store`. The store's page gains Associated functions, the size meter, a key
   filter, copy buttons, formatted JSON, Import and Export, and Edit comment. Resembles
   the current pages (a list and a detail page with dialogs, like ACM); about 8 files touched.

```
KeyValueStore / flags                                   [Edit comment] [Delete]
flags  READY   arn:aws:cloudfront::…:key-value-store/…  [copy]
Details: ID [copy] · Comment · Items 12 · Size 1.9 KB of 5 MB ▓░░░ · Created · Modified
Associated functions: redirect-fn (cloudfront-js-2.0) →
Keys  [filter…]                         [Export] [Import] [Add key]
  Key        Value                              
  beta       {"on": true}  ▸ formatted    [copy][copy][edit][delete]
```

B. **AWS's Edit mode:** the keys table turns editable as a whole, saved as one change. Closer to
   AWS, but a change of more than 50 keys can't be one UpdateKeys, and every row in edit at
   once is hard to read; Import covers bulk changes.

C. **Under CloudFront's Functions:** a tab on the Functions page, as AWS places it. Fewer left-
   panel entries, but the store's page is what people open from a stack, and the panel already
   lists KeyValueStore on its own.

### Decision

Layout A, Claude's call (delegated by Andrew, 2026-12-19). The code stays in
`features/cloudfront-functions/` beside the Functions pages it shares a client with; moving it is
churn with no gain for the person. No new term; `@aws-sdk/client-cloudfront-keyvaluestore` was
already a dev dependency.

## Build

Built 2026-12-19, layout A.

- `features/cloudfront-functions/kvs-data.ts`: AWS's quotas (512-byte keys, 1 KB values, 50 keys
  a change, 5 MB a store), keys pasted in AWS's import format or as `key=value` lines (values keep
  their spaces; duplicates and quotas are problems), export in AWS's format, "replace every key",
  changes of at most 50 keys (deletes first), JSON formatting and the key filter.
- `api/cloudfront-functions/client.ts`: ListKeys 50 a page; UpdateKeys split into changes of 50,
  each at the store's current ETag; UpdateKeyValueStore for the comment; create with first keys
  (waits for READY, then UpdateKeys).
- `import-keys-dialog.tsx` (was `bulk-edit-dialog.tsx`): Import, with "replace every key" or keys
  to delete, and how many changes it takes. `key-dialog.tsx`: bytes against the quotas.
  `create-store-dialog.tsx`: optional first keys.
- `key-value-store-page.tsx`: copy buttons (ARN, ID, each key and value), created time, a size
  meter against 5 MB, Associated functions (from ListFunctions' configurations, each a link), a
  key filter, JSON values formatted on request, Export (AWS's format to the clipboard), Edit
  comment, and a delete dialog naming the functions still reading the store.
- Tests: `test/kvs-data.test.ts`. Smoke: a store with a first key, a key added, the filter, Export
  read back from the clipboard, and the function listed on the store's page.

Left for the next iteration:

- Item counts on the list (one data-plane call per store).
- Export to a file, which needs a save dialog in the main process.
- Disassociating a function from the store's page (today: on the function's page).

## Iterations

- 2026-12-19: iteration 2 (layout A), after the probe. Claude's call (review delegated).
