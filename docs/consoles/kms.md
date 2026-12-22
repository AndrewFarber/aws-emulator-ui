# KMS console (`kms`)

Status: done (iteration 2)
Release: 1.0.1296 · Category: Security, Identity, & Compliance · Custom console: Keys
(`/kms/keys`): every key with its aliases, description, spec, usage, state and creation date, a
filter, and Create key (every spec, tags); one key on its own page (`/kms/keys/$key`) with its
details and aliases, enable or disable, schedule or cancel deletion, rotation, public key, last
used, key policy, tags, and "Try it" (encrypt and decrypt, sign and verify, or generate and
verify a MAC); and Encrypt and decrypt (`/kms/crypto`): decrypt any ciphertext, encrypt with a
chosen key, data keys and random bytes, each with an encryption context

## Research

### Model

56 operations, 55 implemented; the model binds no model resources. The one not implemented is
`DeleteCustomKeyStore`, which no console for a local instance needs (custom key stores front a
CloudHSM cluster or an external key manager). So no page depends on a not-implemented
operation, and the probe decides what's usable.

The nouns that matter for a console:

- Key: `CreateKey` (`KeySpec`, `KeyUsage`, `Description`, `Tags`, `Policy`, `Origin`,
  `MultiRegion`, `BypassPolicyLockoutSafetyCheck`), `DescribeKey`, `ListKeys` (IDs and ARNs
  only, so a list needs `DescribeKey` per key), `EnableKey`, `DisableKey`,
  `UpdateKeyDescription`, `GetKeyLastUsage` (new: the last successful cryptographic operation,
  its time and CloudTrail event ID, and `TrackingStartDate`)
- `KeyMetadata` carries `KeyState` (`Creating`, `Enabled`, `Disabled`, `PendingDeletion`,
  `PendingImport`, `PendingReplicaDeletion`, `Unavailable`, `Updating`), `KeyManager` (`AWS` or
  `CUSTOMER`), `Origin` (`AWS_KMS`, `EXTERNAL`, `AWS_CLOUDHSM`, `EXTERNAL_KEY_STORE`),
  `MultiRegion` and its configuration, `PendingDeletionWindowInDays`, the algorithm lists
  (encryption, signing, MAC, key agreement, encapsulation) and `CurrentKeyMaterialId`
- Key specs: 20 in the model. `SYMMETRIC_DEFAULT`; `RSA_2048`, `RSA_3072`, `RSA_4096`;
  `ECC_NIST_P256`, `ECC_NIST_P384`, `ECC_NIST_P521`, `ECC_SECG_P256K1`,
  `ECC_NIST_EDWARDS25519`; `HMAC_224` to `HMAC_512`; `SM2` (China Regions); `ML_DSA_44`,
  `ML_DSA_65`, `ML_DSA_87` (post-quantum signing); `ML_KEM_512`, `ML_KEM_768`, `ML_KEM_1024`
  (post-quantum key encapsulation). Five usages: `ENCRYPT_DECRYPT`, `SIGN_VERIFY`,
  `GENERATE_VERIFY_MAC`, `KEY_AGREEMENT`, `ENCAPSULATE_DECAPSULATE`
- Deletion: `ScheduleKeyDeletion` (7 to 30 days), `CancelKeyDeletion` (the key stays disabled).
  KMS has no immediate deletion
- Alias: `CreateAlias`, `UpdateAlias` (point an alias at another key), `DeleteAlias`,
  `ListAliases` (all, or one key's; each entry has `CreationDate` and `LastUpdatedDate`)
- Cryptographic operations: `Encrypt` (up to 4,096 bytes, with an optional `EncryptionContext`),
  `Decrypt` (`KeyId` optional for symmetric ciphertext), `ReEncrypt`, `GenerateDataKey` and
  `GenerateDataKeyWithoutPlaintext` (`AES_256`, `AES_128` or a byte count),
  `GenerateDataKeyPair` and its `WithoutPlaintext` form, `Sign` and `Verify` (`MessageType`
  `RAW` or `DIGEST`), `GenerateMac` and `VerifyMac`, `GetPublicKey`, `DeriveSharedSecret`
  (ECDH), `Encapsulate` and `Decapsulate` (ML-KEM), `GenerateRandom`. Most take `DryRun`
- Rotation: `EnableKeyRotation` (`RotationPeriodInDays`, 90 to 2,560), `DisableKeyRotation`,
  `GetKeyRotationStatus` (enabled, period, next date, an on-demand rotation's start),
  `RotateKeyOnDemand`, `ListKeyRotations` (each key material: ID, state, rotation date and
  type `AUTOMATIC` or `ON_DEMAND`)
- Key policy: `GetKeyPolicy`, `PutKeyPolicy`, `ListKeyPolicies` (`default`, and `AWS_RAM` for a
  shared key)
- Tags: `TagResource`, `UntagResource`, `ListResourceTags`
- Grants: `CreateGrant` (grantee, retiring principal, operations, encryption context
  constraints), `ListGrants`, `ListRetirableGrants`, `RetireGrant`, `RevokeGrant`
- Imported key material: `GetParametersForImport`, `ImportKeyMaterial`,
  `DeleteImportedKeyMaterial`
- Multi-Region keys: `ReplicateKey`, `UpdatePrimaryRegion`
- Custom key stores: `CreateCustomKeyStore`, `DescribeCustomKeyStores`,
  `UpdateCustomKeyStore`, `ConnectCustomKeyStore`, `DisconnectCustomKeyStore`, and
  `DeleteCustomKeyStore` (not implemented)

The digest's noun grouping drops a trailing "s" from "Alias", "Aliases" and
"GetKeyRotationStatus" to name their nouns: its singular forms are naive, not the model's.

Resource types: `AWS::KMS::Key` and `AWS::KMS::Alias` are created; `AWS::KMS::ReplicaKey` is not
created. The CDK's `Key` with `multiRegion` makes only the primary key, and a replica needs the
L1 `CfnReplicaKey`, so a deployment rarely meets it.

### Console before iteration 2

Two pages, from `src/frontend/src/features/kms/` and `src/frontend/src/api/kms/`; the left
panel lists one, Keys, under the label "KMS" (`LockIcon`).

- **Keys** (`/kms`): every key, read with `ListKeys` (all pages), then `DescribeKey` for each
  key and `ListAliases` (all pages) once, sorted by first alias, or ID when it has none. Columns:
  key (first alias, "+n more", an "AWS managed" badge, and the ID under it), key spec, usage,
  state (a badge), created. Choosing a key opens its page.
- **Create key:** a dialog with a description, a key spec (four of the twenty:
  `SYMMETRIC_DEFAULT`, `RSA_2048`, `ECC_NIST_P256`, `HMAC_256`), a usage (only RSA offers a
  choice, encrypt or sign) and an optional alias. It opens the new key. If only the alias fails,
  the key stays and a toast says so.
- **A key's page** (`/kms/$key`): first alias or ID as the heading, state badge, ARN; Enable or
  Disable; Schedule deletion (a confirmation with a waiting period, 30 days by default, 7 to
  30); a pending-deletion alert with its date and Cancel deletion. Details: key ID, description,
  spec, usage, state, origin, managed by, created, algorithms, deletion date. Aliases: a table
  (name, ARN), delete per alias (confirmed), and an "Add alias" field. AWS managed keys get no
  actions.
- **Try it** (an enabled key only): by usage, Encrypt and Decrypt tabs (an algorithm select
  when the key has several; the ciphertext carries over to Decrypt; plaintext shown as text, or
  base64 when it isn't UTF-8), Sign and Verify (`RAW` messages), or Generate and Verify MAC.
  Text goes in as UTF-8; results show in a selectable block. A short hint explains some error
  codes (wrong key, damaged ciphertext, disabled key, wrong state). A key with another usage
  (`KEY_AGREEMENT`, `ENCAPSULATE_DECAPSULATE`) says to use the catalog.
- **Smoke test:** creates a key with `alias/smoke-key`, encrypts "round trip" and decrypts it
  (`13-kms`).
- **Tests:** `src/frontend/test/kms-map.test.ts` for the output mapping.

Missing or awkward, against the use cases below:

- Decrypt lives only on one key's page and always sends that key's ID. A person holding a
  ciphertext from their code, an environment variable or another service usually doesn't know
  the key; KMS finds it from the blob for symmetric ciphertext, but the console can't ask that.
- No encryption context on Encrypt or Decrypt, so ciphertext made with one (by the AWS
  Encryption SDK, S3, Secrets Manager or the person's own code) can't be decrypted here, and
  the error hint doesn't mention context as the usual cause.
- Input is UTF-8 text only: no base64 or hex plaintext, no `DIGEST` signing, no file. Output
  has no copy button, and decrypted JSON isn't formatted.
- No data keys: `GenerateDataKey`, the most used call in Python code search and how envelope
  encryption works, isn't offered; nor `GenerateDataKeyWithoutPlaintext`, `ReEncrypt` or
  `GenerateRandom`.
- No public key: an asymmetric key's `GetPublicKey` (as many TypeScript hits as `Sign`) can't be
  shown, copied or downloaded as PEM, though verifying outside KMS needs it.
- No rotation: `enableKeyRotation` is on most CDK keys, yet the page shows neither the status,
  period and next date nor the key materials, and offers no Rotate now.
- No tags, no key policy (what the CDK's `admins` and grants wrote), no description edit, no
  `UpdateAlias`, no last used (`GetKeyLastUsage`), no grants.
- The list has no filter or search, no description column, no way to hide pending-deletion keys
  or AWS managed ones, no copy for ID, ARN or alias, and no bulk action. It calls `DescribeKey`
  once per key on every refresh, which grows with the instance's keys.
- Create offers four specs of twenty: no RSA 3072 or 4096, no other curves, no ML-DSA or ML-KEM,
  HMAC only at 256 bits, and `ECC_NIST_P256` only for signing (AWS also allows
  `KEY_AGREEMENT`); and no tags, policy or multi-Region.
- Deletion defaults to 30 days; locally the person mostly wants the shortest window (7), and
  keys pending deletion keep filling the list (unlike Secrets Manager, KMS can't delete at once).
- Only CloudFormation's stack resources link here (`AWS::KMS::Key` opens `/kms/$key`). Secrets
  Manager's and ECR's create dialogs take a KMS key typed by hand, and their detail pages show a
  key ID or ARN that doesn't link to this page.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-18):
GitHub code search counts, AWS's SDK code examples (from AWS's code library pages, since the
examples repository couldn't be read through the GitHub API from this session), and what the
CDK's constructs create.

| Operation | TypeScript (`<Op>Command`) | Python |
| --- | --- | --- |
| Decrypt | 1,044 | 1,412 (`kms.decrypt(`) |
| Encrypt | 690 | 896 (`kms.encrypt(`) |
| GenerateDataKey | 597 | 2,552 (`generate_data_key(`) |
| Sign | 591 | |
| GetPublicKey | 528 | |
| DescribeKey | 439 | |
| CreateKey | 377 | |
| ScheduleKeyDeletion | 178 | |
| CreateAlias | 166 | |
| ListKeys | 159 | |
| ListAliases | 136 | |
| PutKeyPolicy | 133 | |
| GenerateMac | 132 | |
| Verify | 108 | |
| EnableKeyRotation | 100 | |
| DisableKey | 96 | |
| ReEncrypt | 82 | |
| GenerateDataKeyWithoutPlaintext | 46 | |
| GenerateRandom | 29 | |
| CreateGrant | 20 | |

Where a command name is shared with another service, the query adds `"client-kms"` (Encrypt,
Decrypt, CreateKey, DescribeKey, ListKeys, ListAliases, CreateAlias, Sign, Verify,
GetPublicKey, GenerateDataKey, CreateGrant, GenerateRandom); without it CreateAlias counts 448,
inflated by Lambda's `CreateAliasCommand`. The Python queries are by method name and catch other
libraries (moto's tests, wrappers). Sign has five times Verify's hits and nearly as many as
GetPublicKey, which suggests (unverified) that most code signs with KMS (JWTs, blockchain
transactions) and verifies elsewhere with the public key. CDK usage in TypeScript: `new
kms.Key(` 3,152, `enableKeyRotation` with `kms.Key` 2,216, `grantEncryptDecrypt` 890. Counts are
GitHub's estimates, with forks, vendored code and tests.

- **AWS's code library:** a Hello example (ListKeys) and a basics scenario: CreateKey
  (symmetric), DescribeKey and EnableKey if not enabled, Encrypt, CreateAlias, ListAliases,
  EnableKeyRotation, CreateGrant, ListGrants, RevokeGrant, Decrypt, GetKeyPolicy and
  PutKeyPolicy, CreateKey (`RSA_2048`, `SIGN_VERIFY`) with Sign and Verify, TagResource, then
  cleanup: DeleteAlias, DisableKey, ScheduleKeyDeletion (7 days). Action examples cover 27
  operations, among them GenerateDataKey, GenerateDataKeyWithoutPlaintext, GenerateRandom,
  ReEncrypt, UpdateAlias, ListKeyPolicies, RetireGrant. Its one cross-service scenario is
  DynamoDB table encryption.
  [kms_code_examples](https://docs.aws.amazon.com/code-library/latest/ug/kms_code_examples.md),
  [basics scenario](https://docs.aws.amazon.com/jp_jp/code-library/latest/ug/kms_example_kms_Scenario_Basics_section.md)
- **The CDK:** `kms.Key` creates `AWS::KMS::Key` with `enableKeyRotation`, `rotationPeriod`,
  `pendingWindow` (30 days by default), `keySpec`, `keyUsage`, `multiRegion`, `policy` (replaces
  the default, which gives the account `kms:*`), `admins` and a removal policy; `addAlias`
  makes an `AWS::KMS::Alias`. Grant methods (`grantEncryptDecrypt`, `grants.sign`, …) write to
  the principal's IAM policy, not the key policy. `Key.fromLookup` reads a key by alias at
  synthesis, and `Alias.fromAliasName('alias/aws/s3')` names an AWS managed key. The page
  mentions no custom resources. Many other constructs take an `encryptionKey` (buckets, queues,
  topics, secrets, log groups, tables) and create a key when asked (general knowledge).
  [aws_kms](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_kms-readme.html)

Tiers:

- **Core:** ListKeys, DescribeKey, ListAliases, CreateKey, CreateAlias, Encrypt, Decrypt,
  GenerateDataKey, ScheduleKeyDeletion. The top of every count, the basics scenario, and what
  every `kms.Key` and `addAlias` creates.
- **Common:** Sign, Verify and GetPublicKey (asymmetric signing keys); EnableKeyRotation,
  DisableKeyRotation and GetKeyRotationStatus (most CDK keys turn rotation on); RotateKeyOnDemand
  and ListKeyRotations (cheap to show beside them); EnableKey, DisableKey and CancelKeyDeletion
  (testing failure paths); DeleteAlias, UpdateAlias; GetKeyPolicy (reading what the CDK wrote),
  PutKeyPolicy; TagResource, UntagResource, ListResourceTags; UpdateKeyDescription;
  GenerateMac and VerifyMac (HMAC keys); ReEncrypt, GenerateDataKeyWithoutPlaintext,
  GenerateRandom; GetKeyLastUsage (new, cheap, answers "did my code use this key?").
- **Rare or production-only:** grants (`CreateGrant` 20 hits; AWS services create them for
  their own access in production), `ListRetirableGrants`, `ListKeyPolicies` (`AWS_RAM` needs
  cross-account sharing); imported key material; multi-Region keys (`ReplicateKey`,
  `UpdatePrimaryRegion`; one Region locally); custom key stores; `DeriveSharedSecret`,
  `Encapsulate`, `Decapsulate` and `GenerateDataKeyPair` (specialised, little code yet); `DryRun`
  (permission checks).

### Use cases

For a person running the emulator locally, most frequent first:

1. See what a stack or their code created: find the key by alias, copy its ID, ARN or alias for
   a config or environment variable, and check its spec, usage, state, rotation, tags and the
   policy the CDK wrote.
2. Decrypt a ciphertext they hold (from their code's output, an environment variable, a
   database row, a data key), with its encryption context, to see what's inside and which key
   made it, without knowing the key first.
3. Seed test data: encrypt a value (a token, a JSON config) to paste into a fixture or
   environment variable; generate a data key to test envelope encryption code.
4. Check signing: get an asymmetric key's public key as PEM for code or a JWT library that
   verifies outside KMS; sign and verify a message or digest.
5. Trigger failure paths: disable a key, schedule its deletion, or point an alias at another
   key, then run the code and watch it fail (`DisabledException`, `KMSInvalidStateException`,
   `IncorrectKeyException`); undo it.
6. Reset state: schedule deletion of keys left over from earlier runs (7 days, the shortest),
   several at once, and hide them from the list; delete stray aliases.
7. Watch rotation: rotate now and see that old ciphertext still decrypts, and that the key
   material list grows.
8. See whether code used a key (last used) and which other service's stack resources point at
   it (links from the Secrets Manager and ECR consoles, as CloudFormation's already does).

### How AWS presents it

Researched 2026-12-18 from the KMS developer guide; items marked (unverified) come from general
knowledge of the console, not from a page read.

- **Navigation:** pages for AWS managed keys and Customer managed keys, Keys shared with me (keys
  shared through AWS RAM), and Custom key stores (unverified as a page name).
  [finding-keys](https://docs.aws.amazon.com/kms/latest/developerguide/finding-keys.html)
- **Key tables:** AWS managed keys show Aliases, Key ID and Status by default; more columns
  from Preferences (the gear): Creation date, Key type, Key spec, Key usage, Origin, Expiration
  date, Custom key store ID, Regionality; page size and text wrap too. Sort by alias, key ID or
  key type. Filters (not case-sensitive, across every page): alias, key ID, and for customer
  managed keys also tags (key and value), key type and regionality; a plain search previews
  matches by alias, ID, type or tag key.
  [viewing-console-customize](https://docs.aws.amazon.com/kms/latest/developerguide/viewing-console-customize.html)
- **A key's page:** General configuration on top (alias, ARN, status, creation date,
  description with Edit, last used with the exact time and CloudTrail event on hover, current
  key material, regionality). Tabs: Aliases; Key policy (Edit); Resource shares; Cryptographic
  configuration (key type, spec, usage, origin, algorithm lists); Tags (Edit); Key material and
  rotations (symmetric `AWS_KMS` keys: an automatic rotation checkbox, Rotate now, and the key
  materials with their rotation dates); Regionality (multi-Region keys); Public key (asymmetric
  keys: copy or download). Key actions (enable, disable, schedule deletion) sit in a menu
  (unverified).
  [finding-keys](https://docs.aws.amazon.com/kms/latest/developerguide/finding-keys.html)
- **Key policy:** a "default view" for keys made in the console, grouping Key administrators,
  Key deletion and Key users, with Switch to policy view for the JSON; other keys show the
  policy view.
  [key-policy-viewing](https://docs.aws.amazon.com/kms/latest/developerguide/key-policy-viewing.html)
- **Create key** (a wizard): key type (symmetric or asymmetric) and usage; labels (alias,
  required in the console, not starting with `aws/`; description; tags); administrators and
  "Allow key administrators to delete this key"; users and other accounts; review the key
  policy (Edit); review and finish.
  [create-symmetric-cmk](https://docs.aws.amazon.com/kms/latest/developerguide/create-symmetric-cmk.html)
- **Rotation:** Edit in Automatic key rotation, Enable, an optional period (90 to 2,560 days, 365
  by default); only for symmetric keys with `AWS_KMS` material. Rotate now confirms with a
  warning and the count left (25 on-demand rotations a key); AWS managed keys rotate yearly and
  can't be changed.
  [rotating-keys-enable](https://docs.aws.amazon.com/kms/latest/developerguide/rotating-keys-enable.html),
  [rotating-keys-on-demand](https://docs.aws.amazon.com/kms/latest/developerguide/rotating-keys-on-demand.html)
- **Encryption context:** non-secret key/value pairs bound to the ciphertext as authenticated
  data; decrypting needs the same context, and a mismatch fails as `InvalidCiphertextException`.
  Only symmetric keys take one. `Decrypt` finds a symmetric key from the blob's metadata, but AWS
  recommends naming it; naming the wrong one fails with `IncorrectKeyException`.
  [encrypt_context](https://docs.aws.amazon.com/en_en/kms/latest/developerguide/encrypt_context.html),
  [Decrypt](https://docs.aws.amazon.com/goto/WebAPI/kms/Decrypt)
- AWS's console has no page to encrypt, decrypt or sign (unverified, well known): those are API
  and CLI only.

### How others present it

- **Google Cloud KMS:** a Key inventory tab lists every key in the project with key ring,
  location, current rotation, rotation frequency, next rotation, protection level, purpose,
  labels and status, with a filter box and sortable columns. A key's page lists its versions;
  the header has Rotate and Edit Rotation Period (a period and a start date, or "Never (manual
  rotation)"), and a version's menu offers Make primary version. Worth taking: rotation dates
  as list columns; key versions (key materials) on the key's page.
  [view-keys-by-project](https://docs.cloud.google.com/kms/docs/view-keys-by-project?no_redirect=true),
  [rotate-key](https://docs.cloud.google.com/kms/docs/rotate-key)
- **Azure Key Vault keys:** Generate/Import creates a key; choosing a key lists its versions,
  and the current version offers Download public key. A rotation policy (enabled, rotate after
  creation or before expiry, an expiry for new versions, a near-expiry notification) and Rotate
  Now. Worth taking: Download public key in one press; little else beyond AWS.
  [quick-create-portal](https://learn.microsoft.com/fi-fi/azure/key-vault/keys/quick-create-portal),
  [how-to-configure-key-rotation](https://learn.microsoft.com/en-us/azure/key-vault/keys/how-to-configure-key-rotation)
- **LocalStack's resource browser:** create keys (policy, usage, tags, multi-Region, spec),
  edit the description, open a key, and enable, disable or schedule deletion of several keys at
  once from an Actions menu. LocalStack also takes tags at creation that fix a key's ID
  (`_custom_id_`) or its key material (`_custom_key_material_`), so a test environment can be
  seeded with keys whose old ciphertext still decrypts. Worth taking: bulk actions.
  [kms](https://docs.localstack.cloud/aws/services/kms/)
- **Local KMS** (a KMS mock): seeds keys and aliases from a YAML file at start, with fixed IDs
  and key material (several backing keys simulate a rotated key), and never overwrites a key
  that exists. Worth knowing: people want deterministic keys locally; on the AWS Emulator the
  API's way to that is a key with imported material (`Origin` `EXTERNAL`).
  [local-kms](https://beta.pkg.go.dev/github.com/nsmithuk/local-kms)

Not confirmed from docs: AWS's navigation name for custom key stores and its actions menu; the
columns of Google's versions list; Azure's version columns and permitted-operations display.

Ideas ranked for a person running the emulator locally:

1. Decrypt anything: a console-level Decrypt (and Encrypt) that takes base64 ciphertext and an
   optional encryption context (key/value rows), finds the key itself, and shows the key that
   made it (linked), the plaintext as text, formatted JSON, or base64, with copy buttons. New:
   AWS's console has nothing like it, and it's the second use case.
2. Copy everything: key ID, ARN, aliases, alias ARN, each output, an encrypt or decrypt CLI
   command; on asymmetric keys a Public key section as PEM, copy and download (AWS's Public key
   tab, Azure's Download public key).
3. A list as AWS's tables are, in one: alias, key ID, description, spec, usage, state, created,
   rotation; filter by alias, ID, description or tag; toggles to hide AWS managed keys and keys
   pending deletion (AWS's Preferences and filters, Google's inventory columns).
4. Rotation section: status, period, next rotation, enable or disable with a period, Rotate
   now, and the key materials (`ListKeyRotations`), with a note that old ciphertext still
   decrypts (AWS's Key material and rotations tab, Google's Rotate and Edit Rotation Period).
5. Data keys in Try it: GenerateDataKey shows the plaintext and encrypted data key, then
   decrypts the encrypted one to check; ReEncrypt to another key; GenerateRandom (the top Python
   count; nothing in AWS's console).
6. Details AWS shows that AWS Emulator UI lacks: description (editable), tags (editable), last used
   (`GetKeyLastUsage`), and the key policy as formatted JSON with Edit (AWS's General
   configuration, Tags and Key policy tabs).
7. Reset in bulk: tick several keys and disable, enable or schedule deletion (7 days by
   default locally); repoint an alias to another key with `UpdateAlias` (LocalStack's Actions,
   AWS's alias actions).
8. Create with every spec, grouped by usage (the model's 20 and their allowed usages), tags and
   description; and link other consoles' KMS key fields to this console, with a key picker for
   Secrets Manager's create dialog (AWS's wizard).
9. Try it with binary and digest input: base64 or hex plaintext, `DIGEST` signing, and
   `DeriveSharedSecret` or ML-KEM keys at least shown, not refused.
10. Grants, read-only, for keys that have any (rare locally).

### Probe

Run 2026-12-19 on 1.0.1296 (the script below). KMS behaves as AWS documents nearly everywhere:

- **A fresh instance has no keys and no aliases**; AWS managed keys appear only when a service
  first uses one. CreateKey's defaults, every spec with its allowed usages, and the
  spec-and-usage refusals (`ValidationException`) match AWS; multi-Region keys start `mrk-`.
- **Decrypt without KeyId finds the key** for symmetric ciphertext, and names it; an
  asymmetric ciphertext needs KeyId. **Encryption context is enforced**: the same pairs in any
  order decrypt, other or no pairs fail with `InvalidCiphertextException`. Encrypt refuses more
  than 4,096 bytes; DryRun answers `DryRunOperationException`.
- **Data keys:** GenerateDataKey (32 bytes for AES_256) whose blob decrypts,
  WithoutPlaintext, pairs with a DER public key, GenerateRandom; ReEncrypt to a second key, and
  Decrypt then names it.
- **Real cryptography:** an RSA signature and a DIGEST signature verify in openssl against
  GetPublicKey's DER; HMAC, ECDSA, Ed25519, ML-DSA and DeriveSharedSecret work. (Encapsulate isn't
  in awscli 2.36.31.)
- **States:** DisabledException on a disabled key; KMSInvalidStateException while pending
  deletion (7 to 30 days; 6 refused); cancelling leaves it Disabled. UpdateAlias refuses a key
  of another type or usage; `alias/aws/` is reserved.
- **Rotation:** EnableKeyRotation with a period (90 to 2560 days) and NextRotationDate;
  asymmetric keys refused; RotateKeyOnDemand changes `CurrentKeyMaterialId`, lists an
  `ON_DEMAND` rotation, and old ciphertext still decrypts.
- **GetKeyLastUsage** reports the last operation and time, and nothing for an unused key.
- **Key policies are enforced:** a policy denying the account makes Encrypt fail with
  `AccessDeniedException`; malformed JSON is refused. Tags and grants round-trip.
- **CloudFormation:** a key with rotation and tags and an alias deploys; deleting the stack
  leaves the key `PendingDeletion`.

What the probe should look for, from the model and AWS's docs:

- AWS managed keys: whether a fresh instance has any `alias/aws/*` aliases or keys, and whether
  using a service's default encryption (Secrets Manager, SSM SecureString, S3 `aws:kms`) creates
  one, with `KeyManager` `AWS`.
- `CreateKey`: defaults (`SYMMETRIC_DEFAULT`, `ENCRYPT_DECRYPT`, `AWS_KMS`, `CUSTOMER`,
  `MultiRegion` false), `CurrentKeyMaterialId`; each spec with its allowed usages accepted
  and the rest refused (`ValidationException`); tags and description kept; a default key
  policy giving the account `kms:*`; `MultiRegion` keys with an `mrk-` ID.
- `ListKeys` and `ListAliases` paging with `Limit` and `Marker`; `ListAliases` by `KeyId`; the
  alias entries' dates.
- Aliases: `alias/aws/` names refused; a name in use refused (`AlreadyExistsException`);
  `UpdateAlias` to another key of the same type and usage, and refused for another usage;
  `DescribeKey` by alias name and alias ARN.
- Encrypt and Decrypt: a round trip; Decrypt without `KeyId`; with another key's ID
  (`IncorrectKeyException`); with a wrong or missing encryption context
  (`InvalidCiphertextException`); 4,097 bytes refused; `DryRun`.
- Data keys: `GenerateDataKey` (32 bytes for `AES_256`), and decrypting its `CiphertextBlob`
  gives the same plaintext; `GenerateDataKeyWithoutPlaintext`; `GenerateDataKeyPair`; `ReEncrypt`
  to a second key, then Decrypt with it; `GenerateRandom`.
- Asymmetric: RSA OAEP encryption; `GetPublicKey` returns DER that `openssl` reads; a `Sign`
  signature that `openssl` verifies with that public key (so the signature is real); `DIGEST`
  messages; `Verify` with a wrong signature (`KMSInvalidSignatureException`, not false).
- HMAC: `GenerateMac` and `VerifyMac`, and a wrong MAC (`KMSInvalidMacException`).
- `KEY_AGREEMENT`: `DeriveSharedSecret` against an `openssl` key pair matches the secret
  `openssl` derives. ML-DSA signing and ML-KEM `Encapsulate`/`Decapsulate`: whether they work.
- State: `DisableKey` makes Encrypt fail with `DisabledException` and `Enabled` false;
  `EnableKey`; `UpdateKeyDescription`.
- Rotation: `EnableKeyRotation` with a period (90 and 2,560 accepted, 89 refused);
  `GetKeyRotationStatus` with a next date; refused on an asymmetric key; `RotateKeyOnDemand`
  adds a key material to `ListKeyRotations`, changes `CurrentKeyMaterialId`, and old ciphertext
  still decrypts; `OnDemandRotationStartDate` while it runs.
- `GetKeyLastUsage`: set after an Encrypt, with an operation and time; empty for a new key.
- Tags, key policy (`GetKeyPolicy`, `ListKeyPolicies`, `PutKeyPolicy` refusing bad JSON, and
  whether a policy denying the account is enforced) and grants (create, list, retire, revoke).
- Deletion: 6 days refused; `PendingDeletion` with `DeletionDate` and
  `PendingDeletionWindowInDays`; Encrypt refused (`KMSInvalidStateException`); aliases kept;
  `CancelKeyDeletion` leaves the key `Disabled`. Whether a key past its date is ever deleted
  can't be seen in one run.
- Imported material: an `EXTERNAL` key starts `PendingImport`; `GetParametersForImport`;
  `ImportKeyMaterial` with key material wrapped by `openssl`; then a round trip.
- CloudFormation: a stack with `AWS::KMS::Key` (rotation, `PendingWindowInDays`, tags, policy)
  and `AWS::KMS::Alias`; what deleting the stack does to the key (AWS: schedules deletion).

The probe script, to run again on a new release (it needs `jq` and `openssl`, from the dev
shell):

```sh
#!/usr/bin/env bash
# Probes KMS on a throwaway emulator: the core and common operations in a
# realistic order. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-kms.sh
set -uo pipefail

kms() { aws kms "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }
tmp="$(mktemp -d)"
# A field of one call's output, or empty when the call failed.
field() { local f="$1"; shift; aws kms "$@" --output json 2>/dev/null | jq -r "$f // empty"; }

step "A fresh instance: any keys or aliases (AWS managed ones, alias/aws/*)?"
kms list-keys
kms list-aliases --query 'Aliases[].[AliasName,TargetKeyId]'
check "AWS creates alias/aws/<service> keys only when a service first uses one"

step "CreateKey with no input: the defaults"
key="$(field .KeyMetadata.KeyId create-key)"
kms describe-key --key-id "$key"
check "SYMMETRIC_DEFAULT, ENCRYPT_DECRYPT, Origin AWS_KMS, KeyManager CUSTOMER, Enabled true"
check "MultiRegion false; CurrentKeyMaterialId present; EncryptionAlgorithms [SYMMETRIC_DEFAULT]"

step "CreateKey with a description and tags; each spec with its usages"
app="$(field .KeyMetadata.KeyId create-key --description "Orders key" \
  --tags TagKey=env,TagValue=dev TagKey=team,TagValue=x)"
for pair in RSA_2048:ENCRYPT_DECRYPT RSA_3072:SIGN_VERIFY ECC_NIST_P256:SIGN_VERIFY \
  ECC_NIST_P384:KEY_AGREEMENT ECC_SECG_P256K1:SIGN_VERIFY ECC_NIST_EDWARDS25519:SIGN_VERIFY \
  HMAC_224:GENERATE_VERIFY_MAC HMAC_512:GENERATE_VERIFY_MAC ML_DSA_44:SIGN_VERIFY \
  ML_KEM_768:ENCAPSULATE_DECAPSULATE; do
  printf '%s %s: ' "${pair%%:*}" "${pair##*:}"
  aws kms create-key --key-spec "${pair%%:*}" --key-usage "${pair##*:}" --output json 2>&1 |
    jq -rc '.KeyMetadata | [.KeyState, .SigningAlgorithms, .EncryptionAlgorithms,
      .MacAlgorithms, .KeyAgreementAlgorithms, .EncapsulationAlgorithms]' 2>/dev/null ||
    echo refused
done
step "CreateKey with a spec and a usage it doesn't allow (AWS: ValidationException)"
kms create-key --key-spec HMAC_256 --key-usage ENCRYPT_DECRYPT
kms create-key --key-spec ECC_NIST_P256 --key-usage ENCRYPT_DECRYPT

step "A multi-Region key (AWS: its ID starts mrk-)"
kms create-key --multi-region --query 'KeyMetadata.[KeyId,MultiRegion,MultiRegionConfiguration]'

step "The default key policy, and ListKeyPolicies"
kms get-key-policy --key-id "$app" --policy-name default --query Policy --output text
kms list-key-policies --key-id "$app"
check "AWS: one statement giving arn:aws:iam::<account>:root kms:*; PolicyNames [default]"

step "ListKeys and ListAliases paging (Limit 2)"
page="$(aws kms list-keys --limit 2 --no-paginate --output json)"
echo "$page" | jq '{n: (.Keys | length), Truncated, NextMarker}'
marker="$(echo "$page" | jq -r '.NextMarker // empty')"
[ -n "$marker" ] && kms list-keys --limit 2 --marker "$marker" --no-paginate \
  --query 'length(Keys)' || check "no NextMarker at Limit 2"

step "Aliases: create, a duplicate, an alias/aws/ name, list by key, describe by alias"
kms create-alias --alias-name alias/orders --target-key-id "$app"
kms create-alias --alias-name alias/orders --target-key-id "$key"
check "AWS: AlreadyExistsException"
kms create-alias --alias-name alias/aws/mine --target-key-id "$app"
check "AWS: refused, alias/aws/ is reserved"
kms list-aliases --key-id "$app"
check "entries carry AliasArn, TargetKeyId, CreationDate, LastUpdatedDate"
acct_arn="$(field .KeyMetadata.Arn describe-key --key-id "$app")"
kms describe-key --key-id alias/orders --query KeyMetadata.KeyId
kms describe-key --key-id "${acct_arn%:key/*}:alias/orders" --query KeyMetadata.KeyId

step "Encrypt and Decrypt: a round trip, without KeyId, with another key, with context"
printf '{"token":"abc"}' >"$tmp/plain"
aws kms encrypt --key-id alias/orders --plaintext "fileb://$tmp/plain" --output json |
  jq -r .CiphertextBlob | base64 -d >"$tmp/ct"
kms decrypt --ciphertext-blob "fileb://$tmp/ct" --key-id "$app" \
  --query '[KeyId,EncryptionAlgorithm,KeyMaterialId]'
aws kms decrypt --ciphertext-blob "fileb://$tmp/ct" --output json |
  jq -r .Plaintext | base64 -d; echo
check "Decrypt without KeyId finds the key; the plaintext matches"
kms decrypt --ciphertext-blob "fileb://$tmp/ct" --key-id "$key"
check "AWS: IncorrectKeyException"
aws kms encrypt --key-id "$app" --plaintext "fileb://$tmp/plain" \
  --encryption-context purpose=test,app=orders --output json |
  jq -r .CiphertextBlob | base64 -d >"$tmp/ct-ctx"
kms decrypt --ciphertext-blob "fileb://$tmp/ct-ctx" \
  --encryption-context app=orders,purpose=test --query KeyId
kms decrypt --ciphertext-blob "fileb://$tmp/ct-ctx" --encryption-context purpose=other
kms decrypt --ciphertext-blob "fileb://$tmp/ct-ctx"
check "AWS: the same context in any order decrypts; another or none: InvalidCiphertextException"
head -c 4097 /dev/zero >"$tmp/big"
kms encrypt --key-id "$app" --plaintext "fileb://$tmp/big"
check "AWS: refused, Encrypt takes at most 4,096 bytes"
kms encrypt --key-id "$app" --plaintext "fileb://$tmp/plain" --dry-run
check "AWS: DryRunOperationException"

step "Data keys: GenerateDataKey, decrypt its blob, WithoutPlaintext, a pair, random"
dk="$(aws kms generate-data-key --key-id "$app" --key-spec AES_256 --output json)"
echo "$dk" | jq -r .Plaintext | base64 -d | wc -c
echo "$dk" | jq -r .CiphertextBlob | base64 -d >"$tmp/dk"
[ "$(aws kms decrypt --ciphertext-blob "fileb://$tmp/dk" --output json | jq -r .Plaintext)" = \
  "$(echo "$dk" | jq -r .Plaintext)" ] && echo "data key decrypts" ||
  check "the data key's blob doesn't decrypt to its plaintext"
kms generate-data-key --key-id "$app" --number-of-bytes 16 --query 'length(Plaintext)'
kms generate-data-key-without-plaintext --key-id "$app" --key-spec AES_128 \
  --query '[KeyId,KeyMaterialId]'
kms generate-data-key-pair --key-id "$app" --key-pair-spec ECC_NIST_P256 \
  --query '[KeyPairSpec,length(PublicKey),length(PrivateKeyPlaintext)]'
kms generate-random --number-of-bytes 32 --query 'length(Plaintext)'
check "32 bytes for AES_256 (44 base64 characters); a pair with a DER public key"

step "ReEncrypt to a second key, then Decrypt names the second key"
other="$(field .KeyMetadata.KeyId create-key --description "Second key")"
aws kms re-encrypt --ciphertext-blob "fileb://$tmp/ct" --destination-key-id "$other" \
  --output json | jq -r .CiphertextBlob | base64 -d >"$tmp/ct2"
kms decrypt --ciphertext-blob "fileb://$tmp/ct2" --query KeyId

step "RSA: OAEP encryption; GetPublicKey; a signature openssl verifies"
rsa="$(field .KeyMetadata.KeyId create-key --key-spec RSA_2048 --key-usage ENCRYPT_DECRYPT)"
aws kms encrypt --key-id "$rsa" --plaintext "fileb://$tmp/plain" \
  --encryption-algorithm RSAES_OAEP_SHA_256 --output json | jq -r .CiphertextBlob |
  base64 -d >"$tmp/rsa-ct"
kms decrypt --ciphertext-blob "fileb://$tmp/rsa-ct" --key-id "$rsa" \
  --encryption-algorithm RSAES_OAEP_SHA_256 --query EncryptionAlgorithm
kms decrypt --ciphertext-blob "fileb://$tmp/rsa-ct" --encryption-algorithm RSAES_OAEP_SHA_256
check "AWS: an asymmetric ciphertext needs KeyId"
signer="$(field .KeyMetadata.KeyId create-key --key-spec RSA_2048 --key-usage SIGN_VERIFY)"
aws kms get-public-key --key-id "$signer" --output json | jq -r .PublicKey | base64 -d \
  >"$tmp/pub.der"
openssl pkey -pubin -inform DER -in "$tmp/pub.der" -out "$tmp/pub.pem" &&
  echo "public key reads as DER"
printf 'message to sign' >"$tmp/msg"
aws kms sign --key-id "$signer" --message "fileb://$tmp/msg" --message-type RAW \
  --signing-algorithm RSASSA_PKCS1_V1_5_SHA_256 --output json | jq -r .Signature |
  base64 -d >"$tmp/sig"
openssl dgst -sha256 -verify "$tmp/pub.pem" -signature "$tmp/sig" "$tmp/msg"
check "openssl says Verified OK, so the signature is real"
kms verify --key-id "$signer" --message "fileb://$tmp/msg" --message-type RAW \
  --signing-algorithm RSASSA_PKCS1_V1_5_SHA_256 --signature "fileb://$tmp/sig"
printf 'x' >"$tmp/bad"
kms verify --key-id "$signer" --message "fileb://$tmp/msg" --message-type RAW \
  --signing-algorithm RSASSA_PKCS1_V1_5_SHA_256 --signature "fileb://$tmp/bad"
check "AWS: SignatureValid true; a wrong signature fails with KMSInvalidSignatureException"
openssl dgst -sha256 -binary "$tmp/msg" >"$tmp/digest"
aws kms sign --key-id "$signer" --message "fileb://$tmp/digest" --message-type DIGEST \
  --signing-algorithm RSASSA_PKCS1_V1_5_SHA_256 --output json | jq -r .Signature |
  base64 -d >"$tmp/sig2"
openssl dgst -sha256 -verify "$tmp/pub.pem" -signature "$tmp/sig2" "$tmp/msg"
check "a DIGEST signature verifies against the RAW message"

step "ECDSA and Ed25519 signing, ML-DSA signing"
for spec in ECC_NIST_P256:ECDSA_SHA_256 ECC_NIST_EDWARDS25519:ED25519_SHA_512 \
  ML_DSA_44:ML_DSA_SHAKE_256; do
  k="$(field .KeyMetadata.KeyId create-key --key-spec "${spec%%:*}" --key-usage SIGN_VERIFY)"
  [ -z "$k" ] && { check "${spec%%:*} key refused"; continue; }
  sig="$(field .Signature sign --key-id "$k" --message "fileb://$tmp/msg" --message-type RAW \
    --signing-algorithm "${spec##*:}")"
  printf '%s: ' "${spec%%:*}"
  [ -n "$sig" ] && echo "$sig" | base64 -d >"$tmp/s" &&
    kms verify --key-id "$k" --message "fileb://$tmp/msg" --message-type RAW \
      --signing-algorithm "${spec##*:}" --signature "fileb://$tmp/s" --query SignatureValid ||
    echo "sign failed"
done

step "HMAC: GenerateMac and VerifyMac, and a wrong MAC"
hmac="$(field .KeyMetadata.KeyId create-key --key-spec HMAC_256 \
  --key-usage GENERATE_VERIFY_MAC)"
aws kms generate-mac --key-id "$hmac" --message "fileb://$tmp/msg" \
  --mac-algorithm HMAC_SHA_256 --output json | jq -r .Mac | base64 -d >"$tmp/mac"
kms verify-mac --key-id "$hmac" --message "fileb://$tmp/msg" --mac-algorithm HMAC_SHA_256 \
  --mac "fileb://$tmp/mac"
kms verify-mac --key-id "$hmac" --message "fileb://$tmp/msg" --mac-algorithm HMAC_SHA_256 \
  --mac "fileb://$tmp/bad"
check "AWS: MacValid true; a wrong MAC fails with KMSInvalidMacException"

step "Key agreement: DeriveSharedSecret matches what openssl derives"
ka="$(field .KeyMetadata.KeyId create-key --key-spec ECC_NIST_P256 --key-usage KEY_AGREEMENT)"
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$tmp/mine.pem" 2>/dev/null
openssl pkey -in "$tmp/mine.pem" -pubout -outform DER -out "$tmp/mine-pub.der"
aws kms derive-shared-secret --key-id "$ka" --key-agreement-algorithm ECDH \
  --public-key "fileb://$tmp/mine-pub.der" --output json | jq -r .SharedSecret |
  base64 -d >"$tmp/kms-secret"
aws kms get-public-key --key-id "$ka" --output json | jq -r .PublicKey | base64 -d |
  openssl pkey -pubin -inform DER -out "$tmp/ka-pub.pem"
openssl pkeyutl -derive -inkey "$tmp/mine.pem" -peerkey "$tmp/ka-pub.pem" -out "$tmp/my-secret"
cmp -s "$tmp/kms-secret" "$tmp/my-secret" && echo "shared secrets match" ||
  check "DeriveSharedSecret differs from openssl's ECDH (or failed)"

step "ML-KEM: Encapsulate, then Decapsulate gives the same shared secret"
kem="$(field .KeyMetadata.KeyId create-key --key-spec ML_KEM_768 \
  --key-usage ENCAPSULATE_DECAPSULATE)"
if [ -n "$kem" ]; then
  enc="$(aws kms encapsulate --key-id "$kem" --output json 2>&1)"
  echo "$enc" | jq -c 'keys' 2>/dev/null || echo "$enc"
  check "compare Encapsulate's and Decapsulate's members with the API reference"
else
  check "ML_KEM_768 key refused"
fi

step "Disable and enable: Encrypt on a disabled key (AWS: DisabledException)"
kms disable-key --key-id "$app"
kms describe-key --key-id "$app" --query 'KeyMetadata.[KeyState,Enabled]'
kms encrypt --key-id "$app" --plaintext "fileb://$tmp/plain"
kms decrypt --ciphertext-blob "fileb://$tmp/ct"
kms enable-key --key-id "$app"
kms update-key-description --key-id "$app" --description "Orders key, renamed"
kms describe-key --key-id "$app" --query 'KeyMetadata.[KeyState,Description]'

step "UpdateAlias: to another symmetric key, and to a key of another usage (refused)"
kms update-alias --alias-name alias/orders --target-key-id "$other"
kms list-aliases --key-id "$other" --query 'Aliases[].[AliasName,LastUpdatedDate]'
kms update-alias --alias-name alias/orders --target-key-id "$hmac"
check "AWS: refused, the new key must have the same type and usage"
kms update-alias --alias-name alias/orders --target-key-id "$app"

step "Rotation: enable with a period, status, bounds, asymmetric refused"
kms enable-key-rotation --key-id "$app" --rotation-period-in-days 90
kms get-key-rotation-status --key-id "$app"
kms enable-key-rotation --key-id "$app" --rotation-period-in-days 89
kms enable-key-rotation --key-id "$app" --rotation-period-in-days 2561
kms enable-key-rotation --key-id "$signer"
check "90 accepted with a NextRotationDate; 89, 2561 and an RSA key refused"

step "RotateKeyOnDemand: a new key material, old ciphertext still decrypts"
before="$(field .KeyMetadata.CurrentKeyMaterialId describe-key --key-id "$app")"
kms rotate-key-on-demand --key-id "$app"
kms get-key-rotation-status --key-id "$app" --query OnDemandRotationStartDate
sleep 2
kms list-key-rotations --key-id "$app"
after="$(field .KeyMetadata.CurrentKeyMaterialId describe-key --key-id "$app")"
echo "key material before: $before, after: $after"
kms decrypt --ciphertext-blob "fileb://$tmp/ct" --query KeyMaterialId
check "a ROTATION entry ON_DEMAND; CurrentKeyMaterialId changes; the old ciphertext decrypts"
kms disable-key-rotation --key-id "$app"
kms get-key-rotation-status --key-id "$app"

step "GetKeyLastUsage: after an Encrypt, and for a key never used"
kms get-key-last-usage --key-id "$app"
kms get-key-last-usage --key-id "$key"
check "KeyLastUsage with Operation and Timestamp for the used key; none for the unused one"

step "Tags: list, add, remove"
kms list-resource-tags --key-id "$app"
kms tag-resource --key-id "$app" --tags TagKey=owner,TagValue=probe
kms untag-resource --key-id "$app" --tag-keys team
kms list-resource-tags --key-id "$app" --query 'Tags[].[TagKey,TagValue]'

step "PutKeyPolicy: bad JSON refused; a policy denying the account (enforced?)"
kms put-key-policy --key-id "$other" --policy-name default --policy 'not json'
cat >"$tmp/deny.json" <<'POLICY'
{"Version":"2012-10-17","Statement":[
 {"Effect":"Allow","Principal":{"AWS":"*"},"Action":"kms:*","Resource":"*"},
 {"Effect":"Deny","Principal":{"AWS":"*"},"Action":"kms:Encrypt","Resource":"*"}]}
POLICY
kms put-key-policy --key-id "$other" --policy-name default --policy "file://$tmp/deny.json"
kms get-key-policy --key-id "$other" --query Policy --output text
kms encrypt --key-id "$other" --plaintext "fileb://$tmp/plain" --query KeyId
check "whether the Deny is enforced (AWS: AccessDeniedException); notes say either way"

step "Grants: create, list, retire, revoke"
acct="$(aws sts get-caller-identity --query Account --output text 2>/dev/null)"
grant="$(field .GrantId create-grant --key-id "$app" --name probe-grant \
  --grantee-principal "arn:aws:iam::${acct:-000000000000}:root" \
  --operations Encrypt Decrypt --constraints EncryptionContextSubset={app=orders})"
kms list-grants --key-id "$app"
kms revoke-grant --key-id "$app" --grant-id "$grant"
kms list-grants --key-id "$app" --query 'length(Grants)'
kms list-retirable-grants --retiring-principal "arn:aws:iam::${acct:-000000000000}:root"

step "Imported key material: PendingImport, parameters, import, round trip"
ext="$(field .KeyMetadata.KeyId create-key --origin EXTERNAL)"
kms describe-key --key-id "$ext" --query 'KeyMetadata.[KeyState,Origin]'
params="$(aws kms get-parameters-for-import --key-id "$ext" \
  --wrapping-algorithm RSAES_OAEP_SHA_256 --wrapping-key-spec RSA_2048 --output json)"
echo "$params" | jq -r .PublicKey | base64 -d >"$tmp/wrap.der"
echo "$params" | jq -r .ImportToken | base64 -d >"$tmp/token"
openssl rand 32 >"$tmp/material"
openssl pkeyutl -encrypt -in "$tmp/material" -out "$tmp/wrapped" -inkey "$tmp/wrap.der" \
  -keyform DER -pubin -pkeyopt rsa_padding_mode:oaep -pkeyopt rsa_oaep_md:sha256 \
  -pkeyopt rsa_mgf1_md:sha256
kms import-key-material --key-id "$ext" --encrypted-key-material "fileb://$tmp/wrapped" \
  --import-token "fileb://$tmp/token" --expiration-model KEY_MATERIAL_DOES_NOT_EXPIRE
kms describe-key --key-id "$ext" --query 'KeyMetadata.[KeyState,ExpirationModel]'
kms encrypt --key-id "$ext" --plaintext "fileb://$tmp/plain" --query KeyId
check "PendingImport before, Enabled after; Encrypt works with the imported material"

step "Custom key stores: none, and DeleteCustomKeyStore (not implemented)"
kms describe-custom-key-stores

step "ScheduleKeyDeletion: 6 days refused; 7 days; state, date; Encrypt refused; cancel"
kms schedule-key-deletion --key-id "$key" --pending-window-in-days 6
kms schedule-key-deletion --key-id "$key" --pending-window-in-days 7
kms describe-key --key-id "$key" \
  --query 'KeyMetadata.[KeyState,DeletionDate,PendingDeletionWindowInDays,Enabled]'
kms encrypt --key-id "$key" --plaintext "fileb://$tmp/plain"
check "AWS: KMSInvalidStateException while PendingDeletion"
kms create-alias --alias-name alias/doomed --target-key-id "$key"
kms cancel-key-deletion --key-id "$key"
kms describe-key --key-id "$key" --query 'KeyMetadata.[KeyState,DeletionDate]'
check "AWS: Disabled after cancelling, with no DeletionDate"

step "CloudFormation: a key with rotation and tags, and an alias; then delete the stack"
cat >"$tmp/stack.json" <<'TEMPLATE'
{"Resources":{
 "Key":{"Type":"AWS::KMS::Key","Properties":{"Description":"From a stack",
  "EnableKeyRotation":true,"PendingWindowInDays":7,
  "Tags":[{"Key":"stack","Value":"probe"}],
  "KeyPolicy":{"Version":"2012-10-17","Statement":[{"Effect":"Allow",
   "Principal":{"AWS":{"Fn::Sub":"arn:aws:iam::${AWS::AccountId}:root"}},
   "Action":"kms:*","Resource":"*"}]}}},
 "Alias":{"Type":"AWS::KMS::Alias","Properties":{"AliasName":"alias/from-stack",
  "TargetKeyId":{"Ref":"Key"}}}},
 "Outputs":{"KeyArn":{"Value":{"Fn::GetAtt":["Key","Arn"]}}}}
TEMPLATE
aws cloudformation create-stack --stack-name kms-probe --template-body "file://$tmp/stack.json"
aws cloudformation wait stack-create-complete --stack-name kms-probe 2>&1
aws cloudformation describe-stacks --stack-name kms-probe \
  --query 'Stacks[0].[StackStatus,Outputs]' --output json
stack_key="$(field '.KeyMetadata.KeyId' describe-key --key-id alias/from-stack)"
kms get-key-rotation-status --key-id "$stack_key" --query KeyRotationEnabled
kms list-resource-tags --key-id "$stack_key" --query 'Tags[].[TagKey,TagValue]'
aws cloudformation delete-stack --stack-name kms-probe
aws cloudformation wait stack-delete-complete --stack-name kms-probe 2>&1
kms describe-key --key-id "$stack_key" \
  --query 'KeyMetadata.[KeyState,PendingDeletionWindowInDays]'
check "rotation on, tags kept (plus aws:cloudformation:* tags?); after delete: PendingDeletion, 7"

step "What's left: every key with its state, then every alias"
for k in $(aws kms list-keys --output json | jq -r '.Keys[].KeyId'); do
  aws kms describe-key --key-id "$k" --output json |
    jq -rc '.KeyMetadata | [.KeyId, .KeySpec, .KeyUsage, .KeyState, .KeyManager]'
done
kms list-aliases --query 'Aliases[].[AliasName,TargetKeyId]'
rm -rf "$tmp"
```

## Plan

### Operations

- **Core:** ListKeys, DescribeKey, ListAliases (Keys); CreateKey, CreateAlias, DeleteAlias,
  EnableKey, DisableKey, ScheduleKeyDeletion, CancelKeyDeletion (a key's page); Encrypt, Decrypt
  (a key's Try it, and Encrypt and decrypt).
- **Common:** GetPublicKey, GetKeyRotationStatus, EnableKeyRotation, DisableKeyRotation,
  RotateKeyOnDemand, ListKeyRotations, UpdateKeyDescription, ListResourceTags, TagResource,
  UntagResource, GetKeyPolicy, PutKeyPolicy, GetKeyLastUsage (a key's page); GenerateDataKey,
  GenerateRandom (Encrypt and decrypt); Sign, Verify, GenerateMac, VerifyMac (Try it, as now).
- **Left out:** grants, imported key material, custom key stores, multi-Region replicas,
  DeriveSharedSecret and ML-KEM (rare locally; the generic console has them), ReEncrypt (Decrypt
  then Encrypt covers it), UpdateAlias (delete and add covers it).

### Workflows

- Decrypt anything: paste base64 ciphertext and optional context pairs; KMS finds the key; the
  page shows the key (linked), the plaintext as text, formatted JSON or base64, with copy
  (Decrypt, on Encrypt and decrypt).
- Encrypt a value for a fixture: pick a key, text or base64, optional context, copy the
  ciphertext (Encrypt).
- Test envelope encryption: generate a data key, see plaintext and encrypted key, decrypt the
  encrypted one; random bytes (GenerateDataKey, GenerateRandom).
- Inspect a key: copy ID, ARN, aliases; rotation status, period, next date, materials; Rotate
  now; enable or disable rotation with a period; description and tags editable; the key policy
  as JSON with Edit; last used; an asymmetric key's public key as PEM (a key's page).
- Trigger failures and reset: disable, enable, schedule deletion (7 days by default here),
  cancel (as now).
- Find keys: filter by alias, ID or description; hide keys pending deletion (Keys).
- Create any spec, grouped by usage, with a description and tags.

### Layouts

A. **Keys, a key, and Encrypt and decrypt (recommended).** `/kms/keys`, `/kms/keys/$key`,
   `/kms/crypto`. The key's page gains Rotation, Public key, Tags, Key policy and Last used;
   encryption context lives on Encrypt and decrypt. Resembles the current pages and S3's object
   tools.

```
KMS / Encrypt and decrypt
[Decrypt] [Encrypt] [Data key] [Random]
  Ciphertext (base64) [....................................]
  Encryption context  key [app]  value [orders]  [+]
  [Decrypt]
  Key: alias/orders (27ca5d17…) →    Plaintext: {"token": "abc"}  [copy] [base64]
```

B. **Tabs on the key's page** (General, Rotation, Policy, Tags, Try it), as AWS's key page, with
   the global Decrypt as a dialog on Keys. Tidier per key, but hides rotation and policy behind
   tabs that the CDK sets on most keys.

C. **Keep today's two pages, add only sections.** Smallest change, but "decrypt a ciphertext
   whose key I don't know" has no home.

### Decision

Layout A, Claude's call (delegated by Andrew, 2026-12-19). Deletion defaults to 7 days, the
shortest, since locally the person wants keys gone. No new term; `@aws-sdk/client-kms` was
already a dev dependency.

## Build

Built 2026-12-19, layout A.

- Routes: Keys at `/kms/keys`, a key at `/kms/keys/$key` (CloudFormation's link follows), Encrypt
  and decrypt at `/kms/crypto`.
- `features/kms/kms-data.ts`: the model's 20 key specs with the usages AWS allows, public keys as
  PEM, base64 checks, rotation periods (90 to 2560 days), the key filter.
- `crypto-page.tsx`: Decrypt any ciphertext (KMS finds the key; the key links to its page; the
  plaintext as JSON, text and base64), Encrypt with a chosen key (text or base64), Data key
  (plaintext and encrypted copy, then decrypt the copy to check), Random; each with an encryption
  context and copy buttons, and hints for KMS's error codes.
- `key-sections.tsx` on the key's page: Rotation (automatic on or off with a period, next date,
  Rotate now, past rotations), Public key (PEM, copy), Last used, Key policy (JSON, Edit), Tags,
  and the description editable. Copy buttons for the ARN, ID and aliases.
- `create-key-dialog.tsx`: every spec with its usages, and tags. `keys-page.tsx`: a filter, a
  description column, keys pending deletion hidden unless asked. Deletion defaults to 7 days.
- Tests: `test/kms-data.test.ts`. Smoke: encrypt on the key's page, see Rotate now, then decrypt
  the same ciphertext on Encrypt and decrypt without naming the key.

Left for the next iteration:

- Selecting several keys to disable or schedule deletion at once.
- Links from Secrets Manager's and ECR's KMS key fields to the key's page, and a key picker in
  their create dialogs.
- Grants (read-only) and DIGEST signing in Try it.

## Iterations

- 2026-12-19: iteration 2 (layout A), after the probe. Claude's call (review delegated).
