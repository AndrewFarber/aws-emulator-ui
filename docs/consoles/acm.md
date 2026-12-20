# ACM console (`acm`)

Status: done (iteration 2)
Release: 1.0.1296 · Category: Security, Identity, & Compliance · Custom console: Certificates
(`/acm`: domain, status, type, key algorithm, in use, not after; filter by domain and status;
request a DNS-validated certificate, import one, delete one, several, or every failed or
timed-out request) and a certificate's page (`/acm/$certificate`: details with In use by links,
DNS validation with "Add the records to Route 53" (creating missing zones), PEM text once
issued, Export, Reimport, tags, renew for private certificates, delete)

## Research

### Model

55 operations, 40 implemented. The model binds no model resources; operations group by noun.

- Certificate: `RequestCertificate`, `ImportCertificate`, `ListCertificates`,
  `SearchCertificates`, `DescribeCertificate`, `GetCertificate`, `ExportCertificate`,
  `RenewCertificate`, `RevokeCertificate`, `DeleteCertificate`, `UpdateCertificateOptions`,
  `ListCertificateDomainValidations`, `ResendValidationEmail`
- Tags, twice: `AddTagsToCertificate`, `ListTagsForCertificate`, `RemoveTagsFromCertificate`,
  and the generic `TagResource`, `UntagResource`, `ListTagsForResource`
- Account: `GetAccountConfiguration`, `PutAccountConfiguration` (expiry events, days before)
- ACME (new): endpoints, domain validations, external account bindings and accounts, 18
  operations, all implemented. They make ACM a managed ACME server for clients such as certbot.
- Not implemented: the 15 inventory and member operations (`SearchInventory`,
  `Get/PutInventoryConfiguration`, `GetInventoryInsights`, `ListInventory*`,
  `*MemberCertificate*`, `UpdateMemberCertificateOptions`). All are organization-wide; none
  is one a console here needs.

What the model holds beyond what the current console uses:

- `RequestCertificate` takes `Tags`, `Options` (`Export`: `ENABLED` makes a public
  certificate exportable; `CertificateTransparencyLoggingPreference`, deprecated),
  `CertificateAuthorityArn` (a private certificate from an ACM PCA CA; acmpca's 29 operations
  are all implemented), `DomainValidationOptions` (`ValidationDomain` for email),
  `KeyAlgorithm` (seven values, RSA_1024 to EC_secp521r1), `ManagedBy` (`CLOUDFRONT`),
  `CertificateUsage` and `RootHierarchyType`.
- `ImportCertificate` takes `Tags` and `CertificateArn`, which reimports over an existing
  certificate, keeping its ARN.
- `ExportCertificate` takes a passphrase and returns the certificate, its chain and the private
  key encrypted with it. AWS allows it for private certificates and for public ones requested
  with `Export` on.
- `RevokeCertificate` takes one of 11 reasons; AWS revokes only public certificates that were
  exported.
- `DescribeCertificate` also gives `Subject`, `SignatureAlgorithm`, `KeyUsages`,
  `ExtendedKeyUsages`, `Options`, `ManagedBy`, `CertificateAuthorityArn`, `RenewalSummary`
  (status, reason, its own validations), `RevokedAt`, `RevocationReason`,
  `CertificateKeyPairOrigin` (`AWS_MANAGED`, `ACME`, `CUSTOMER_PROVIDED`) and the ACME endpoint
  and account.
- `ListCertificates`' summaries now carry most of that too (key algorithm, export option,
  exported, renewal eligibility, created, issued, imported, revoked), and it sorts. It leaves
  out non-RSA keys unless `Includes.keyTypes` names them, and some statuses unless asked.
- `SearchCertificates` (new in 2026) takes a filter statement (`And`, `Or`, `Not`) over X.509
  attributes (subject, a DNS name that equals or contains a value, key usage, key algorithm,
  serial, a range of not before or not after) and ACM's own (status, renewal status, type, in
  use, exported, export option, validation method, managed by, key pair origin), and sorts by
  any of 21 fields.

Resource types: `AWS::CertificateManager::Certificate`, `AcmeEndpoint` and
`AcmeExternalAccountBinding` are created; `AWS::CertificateManager::Account` (expiry events) is
not created.

### Console before iteration 2

Two pages, both from the first ACM pass (no notes were kept then):

- **Certificates** (`/acm`): every certificate, whatever its status or key type, sorted by
  domain, with domain (a link to its page), status badge, type, in use, not after, and a delete
  button per row. It polls every 3 seconds while any is pending validation. Request
  certificate: a domain, additional names one per line, and RSA_2048 or EC_prime256v1, always
  DNS-validated. Import certificate: certificate, private key and chain, pasted as PEM.
- **A certificate** (`/acm/$certificate`, by the ID at the end of its ARN): type and status
  badges, Renew (private certificates only) and Delete. A failed request explains the
  emulator's rule for reserved names. While pending: a note on how the emulator validates
  (about three seconds after the CNAMEs appear in a public Route 53 hosted zone on the
  instance; outside reserved names the domain must also be registered with Route 53 Domains)
  and "Add the records to Route 53", which upserts each record into the longest public zone
  that answers for it, or fails naming the record without one. Then details (ARN, names, key
  algorithm, issuer, serial, validity, requested or imported, renewal eligibility, in use by),
  the DNS validation table, the PEM text and chain once issued (the emulator keeps none for
  the certificates it issues, which the page explains), and tags (add, remove).

These claims about the emulator come from the code's comments; they weren't probed this
session. The smoke test requests `www.smoke.example.com`, adds its records and waits for
Issued; `src/frontend/test/acm-map.test.ts` covers the mapping and the zone match.

What's missing or awkward, against the use cases below:

- **Copying:** the ARN, which a CDK `Certificate.fromCertificateArn`, a CloudFront
  distribution or an app's config needs, has no copy button; nor has the ID, a validation
  record's name or value, or the PEM text.
- **Getting the material out:** no download of the PEM or chain, and no `ExportCertificate`,
  so the private key of a certificate ACM made can't be had; requests can't set `Export`.
- **Requesting:** no tags, no export option, no email validation, no private certificate from a
  CA on the instance (so the Renew button can only appear for one made elsewhere), and only two
  of the key algorithms (the CDK offers EC_secp384r1 too).
- **Validation:** when no public zone answers for a record, the button only fails; it doesn't
  offer to create the zone, or link to the Route 53 zone it wrote into.
- **Finding and resetting:** no search or filter (domain, status, type, expiry), no choosing
  several to delete, no "delete every failed or timed-out request". Key algorithm, renewal
  eligibility and created time aren't columns.
- **In use:** "In use by" lists bare ARNs, not links to the CloudFront or API Gateway pages that
  hold them; the list shows only Yes or No.
- **Lifecycle:** no revoke, no reimport over an imported certificate (to test a new expiry), no
  resend validation email, no renewal summary, no options.
- **Details:** subject, signature algorithm, key usages, extended key usages, managed by, the
  CA, revocation and key pair origin aren't shown.
- **Seeding:** importing needs a certificate and key made elsewhere (openssl, mkcert); nothing
  in the console makes a throwaway one.
- **Cost of opening a page:** `describeCertificate` lists every certificate to find the ARN
  for an ID, and repeats that on every 3-second poll while pending.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-18):
GitHub code search counts, AWS's SDK code examples, the developer guide, and what the CDK's
constructs create.

| Operation | TypeScript (`<Op>Command`) | with `"client-acm"` | Python (`<op>(`, with "acm") |
| --- | --- | --- | --- |
| DescribeCertificate | 340 | 229 | 1,396 |
| ListCertificates | 327 | 215 | 1,284 |
| DeleteCertificate | 272 | 111 | |
| RequestCertificate | 235 | 202 | 2,184 (no "acm"; moto's implementation too) |
| GetCertificate | 123 | 57 | |
| ImportCertificate | 117 | | 1,156 |
| ListTagsForCertificate | 90 | | |
| RevokeCertificate | 87 (mostly ACM PCA's) | | |
| GetAccountConfiguration | 71 (several services' command) | | |
| AddTagsToCertificate | 68 | | |
| ExportCertificate | 49 | | |
| RenewCertificate | 46 | | |
| UpdateCertificateOptions | 36 | | |
| ResendValidationEmail | 33 | | |
| SearchCertificates | 9 (new in 2026) | | |

Counts are GitHub's estimates, with forks, vendored code and tests. Several names clash with
other services: IoT has `DescribeCertificate`, `ListCertificates` and `DeleteCertificate`,
Lightsail `DeleteCertificate`, ACM PCA `GetCertificate` and `RevokeCertificate`, DMS and
Transfer `ImportCertificate`; the `"client-acm"` column narrows to files that import ACM's
client. Like Route 53, ACM is mostly reached through CloudFormation and the CDK.

- **AWS's SDK example** (Python's "import, list, remove" scenario): RequestCertificate (DNS,
  with two SANs), ImportCertificate, ListCertificates for ISSUED, DescribeCertificate,
  GetCertificate on the imported one, AddTagsToCertificate, ListTagsForCertificate,
  RemoveTagsFromCertificate, DeleteCertificate; ResendValidationEmail is listed as an action.
  [scenario](https://docs.aws.amazon.com/code-library/latest/ug/acm_example_acm_Usage_ImportListRemove_section.html)
- **The CDK:** `acm.Certificate` requests a public certificate (email validation by default);
  `CertificateValidation.fromDns(zone)` and `fromDnsMultiZone` have CloudFormation write the
  validation records into Route 53, and the stack waits until the certificate is issued;
  `keyAlgorithm` (RSA_2048, EC_prime256v1, EC_secp384r1), `transparencyLoggingEnabled`,
  `allowExport`; `PrivateCertificate` from an ACM PCA CA; `Certificate.fromCertificateArn`
  imports one by ARN; `metricDaysToExpiry` for alarms.
  [README](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_certificatemanager-readme.html)
  The old `DnsValidatedCertificate` used a custom resource (unverified; the README doesn't say).

Tiers:

- **Core:** ListCertificates, DescribeCertificate, RequestCertificate (DNS), DeleteCertificate,
  ImportCertificate. The top of every count and the SDK scenario; the CDK's `Certificate`.
- **Common:** GetCertificate (the PEM), the certificate tag operations, ExportCertificate (new,
  but what lets a local HTTPS server use the certificate), RenewCertificate on private
  certificates, SearchCertificates (filtering), reimport (ImportCertificate with an ARN).
- **Rare or production-only:** RevokeCertificate (exported certificates only),
  ResendValidationEmail and email validation (AWS deprecates email validation during 2027),
  UpdateCertificateOptions (transparency logging is deprecated), account configuration (expiry
  events; its resource type is not created), ListCertificateDomainValidations (email-to-DNS
  migration), the generic `TagResource` family (duplicates), ACME endpoints, accounts and
  bindings (a real ACME client against a local instance is unusual), and everything not
  implemented (organization inventory and members).

### Use cases

For a person running the emulator locally, most frequent first:

1. See what a stack or their code made: the certificate's status, names, ARN (to copy into
   config or a `fromCertificateArn`), validation records, and what uses it (CloudFront, an API
   Gateway domain).
2. Get a pending certificate issued, so the stack or flow waiting on it goes on: put its
   records into Route 53 (making the zone if there's none) and watch it reach Issued.
3. Seed test data: request a few certificates (names, key algorithms, tags), or import a
   throwaway self-signed one, including one about to expire or expired, for code that picks a
   certificate by domain or checks expiry.
4. Take the material out for local use: the PEM and chain, or an exported certificate with its
   key, for a local HTTPS server or a client trust test.
5. Reset: delete several certificates at once, especially failed and timed-out requests left
   by repeated deployments.
6. Find one certificate among many: by domain, status, type or expiry.
7. Exercise lifecycle paths their code handles: renew a private certificate, reimport with a
   new expiry, revoke an exported one, and see delete refused while something uses it.

### How AWS presents it

Researched 2026-12-18 from ACM's user guide; items marked (unverified) come from general
knowledge of the console, not from a page read.

- **List certificates:** default columns Domain name, Type, Status, "In use?" and Renewal
  eligibility; optional ones (from the settings icon) Additional domain names, Requested at,
  Issued at, Not before, Not after, Revoked at, Name tag and Renewal status. A property filter
  bar filters by common name, status, type, key algorithm and more, combined with AND or OR;
  page size and which columns show are preferences. Each row opens by its certificate ID.
  [gs-acm-list](https://docs.aws.amazon.com/acm/latest/userguide/gs-acm-list.html)
- **Search (2026):** a search bar by domain name, ARN and validity, the console side of
  `SearchCertificates`.
  [announcement](https://aws.amazon.com/about-aws/whats-new/2026/03/aws-certificate-manager-search)
- **A certificate's page:** Certificate status (identifier, ARN, type, status, detailed
  status), Domains (each name with its validation status, and the CNAME name and value),
  Details (in use, domain name, managed by, number of additional names, serial, public key
  info, signature algorithm, "Can be used with", requested, issued, imported, not before, not
  after, renewal eligibility, renewal status, CA), and Tags.
  [gs-acm-describe](https://docs.aws.amazon.com/acm/latest/userguide/gs-acm-describe.html)
- **DNS validation:** the Domains section gives each CNAME; **Create records in Route 53**
  writes them into the zone when the person can and the name isn't validated yet, ending in
  "Successfully created DNS records"; **Export to CSV** for other DNS providers. Pending can
  last 30 minutes after the records exist; after 72 hours it's Validation timed out, and the
  fix is a new request.
  [dns-validation](https://docs.aws.amazon.com/acm/latest/userguide/dns-validation.html)
- **Request a public certificate:** domain names with "Add another name to this certificate"
  (a wildcard doesn't cover its apex), **Enable export**, DNS or email validation, key
  algorithm, tags, then Request; back on the list, the new certificate is Pending validation.
  [acm-public-certificates](https://docs.aws.amazon.com/acm/latest/userguide/acm-public-certificates.html)
- **Export:** select a certificate, **More actions**, then **Export** (or Export on its page);
  type and confirm a passphrase; download or copy the PEM files, the key as an `ENCRYPTED
  PRIVATE KEY`. Public certificates from before June 17, 2025 can't be exported.
  [export-public-certificate](https://docs.aws.amazon.com/acm/latest/userguide/export-public-certificate.html)
- Request, Import, Delete, Renew (private) and Revoke as buttons or under More actions
  (unverified as a set); deleting confirms by typing `delete` (unverified).

### How others present it

- **Google Cloud Certificate Manager:** a Certificates tab, beside a Classic Certificates tab
  for load balancer certificates it doesn't manage; a certificate's details page with an
  **Equivalent REST** button showing the API's output; Add Certificate chooses Google-managed
  or self-managed, and for DNS authorization creates any missing authorization from the same
  form; a self-managed certificate's certificate and key can be replaced in place with Edit;
  delete by checkbox and a confirm, refused while a certificate map entry references it.
  Worth taking: making what validation needs from the request form; replace in place; the raw
  output one click away.
  [certificates](https://docs.cloud.google.com/certificate-manager/docs/certificates)
- **Azure Key Vault certificates:** Generate/Import, where Generate makes a self-signed
  certificate from a subject and defaults; a certificate opens to its current version, with
  "Download in CER format" and "Download in PFX/PEM format"; the private key comes out only when
  the policy made it exportable at creation.
  [quick-create-portal](https://learn.microsoft.com/azure/key-vault/certificates/quick-create-portal),
  [export](https://learn.microsoft.com/en-in/Azure/key-vault/certificates/how-to-export-certificate)
  Worth taking: generate a self-signed certificate on the spot; downloads named by format.
- **LocalStack's resource browser:** "Create Certificate", "View Certificate" (click its domain),
  and delete by selecting several and Actions, Remove Selected; its ACM implements 14 of 40
  operations. Nothing to take beyond selecting several.
  [acm](https://docs.localstack.cloud/aws/services/acm/)
- **KeyStore Explorer (desktop):** shows a certificate's details and X.509 extensions from a
  keystore, a file or a TLS site; validates its path and revocation; exports in several
  formats; generates key pairs with self-signed certificates and chosen extensions.
  Worth taking: the certificate decoded (extensions, usages); generating a
  throwaway certificate.
  [features](https://keystore-explorer.org/features.html)

Not confirmed from docs: GCP's list columns and validation status display, Azure's versions
list, LocalStack's ACM detail fields.

Ideas ranked for a person running the emulator locally:

1. Copy buttons for the ARN everywhere (list row and page), and for the ID, each validation
   record and the PEM (AWS shows the ARN; GCP's Equivalent REST). The ARN is what a stack or
   app needs next.
2. Validation in one step: "Add the records to Route 53", and when no public zone answers,
   offer to create it (GCP creates the DNS authorization from the form); copy or CSV of the
   records (AWS's Export to CSV) and a link to the zone written.
3. Take the material out: copy or download the PEM and chain, and Export with a passphrase for
   exportable and private certificates, with the openssl line that decrypts the key (AWS,
   Azure). The request form gains "Allow export".
4. A filter on the list by domain, status, type, key algorithm and expiry, through
   `SearchCertificates` or client-side, with optional columns (AWS's filter bar and columns).
5. Select several to delete, and delete every failed or timed-out request (LocalStack, GCP).
6. "In use by" as links to the CloudFront distribution or API Gateway domain on the instance
   (new; AWS shows only Yes or No).
7. Generate a throwaway self-signed certificate to import, with names and validity (expired or
   expiring included), as Azure's Generate and KeyStore Explorer do. Needs code that makes keys,
   in the engine or the renderer's Web Crypto (a new method, not an ACM operation).
8. Request a private certificate from an ACM PCA CA on the instance, then renew it and watch
   the renewal summary (AWS, the CDK's `PrivateCertificate`).
9. Reimport over an imported certificate (GCP's replace in place), to test a new expiry.
10. Show what the details lack today: subject, signature algorithm, key usages, options,
    renewal summary, revocation (AWS's Details, KeyStore Explorer's decoded certificate).

### Probe

Run 2026-12-19 on 1.0.1296 (the script below). Results:

- **DNS validation works end to end:** with a public hosted zone for the names, the records are
  there at once; once the CNAMEs are in the zone the certificate is `ISSUED` in about 3 seconds.
  The wildcard and its apex share one record. ListCertificates leaves EC certificates out unless
  `keyTypes` asks for them, as AWS documents.
- **Names with no zone:** under `example.com` the request goes `FAILED` with
  `ADDITIONAL_VERIFICATION_REQUIRED`; elsewhere it stays `PENDING_VALIDATION`.
- **Issued details** are full: subject, serial, `SHA256WITHECDSA`, key usages, extended key usages,
  not before and after (13 months), issuer "Amazon".
- **GetCertificate** returns the PEM and chain. **ExportCertificate** with a passphrase returns
  an encrypted private key whose public half matches the certificate (openssl), and is refused
  for a certificate requested without `Export`.
- **ImportCertificate** works, and reimporting over the same ARN with a new expiry too; a
  mismatched key is refused. RenewCertificate is refused for imported and public certificates.
- **A private certificate from ACM PCA** couldn't be had: the probe's CA certificate import was
  refused (`ImportCertificateAuthorityCertificate`), so the request stayed `FAILED`.
- **Tags** go through AddTagsToCertificate and ListTagsForCertificate; the generic TagResource
  pair refuses certificates. UpdateCertificateOptions, SearchCertificates and the account's
  expiry events work.
- **In use:** an API Gateway v2 custom domain on a certificate shows in `InUseBy`, and delete
  fails with `ResourceInUseException`. RevokeCertificate needs an exportable certificate.
- **CloudFormation** writes the validation CNAME itself (`DomainValidationOptions` with a zone),
  and the certificate is `ISSUED`.

What the probe should look for, from the model and AWS's docs:

- `RequestCertificate`: whether `DomainValidationOptions[].ResourceRecord` is there at once or
  after a few seconds, as AWS warns; a wildcard and its apex sharing one record; `Options`,
  `KeyAlgorithm` and `Tags` kept.
- `ListCertificates`: whether it leaves out EC keys without `Includes.keyTypes`, and statuses
  without `CertificateStatuses`, as AWS does (the console asks for every one); paging at
  `MaxItems`; whether the new summary members (`KeyAlgorithm`, `ExportOption`, `CreatedAt`,
  `RenewalEligibility`) are filled.
- Validation: how long after the CNAMEs exist the status becomes `ISSUED`, and each name's
  `ValidationStatus`; what happens to a name under `example.com` with no zone (the console says
  `FAILED` at once, and gives the reason) and to a name elsewhere (the console says it also
  needs Route 53 Domains); whether anything ever reaches `VALIDATION_TIMED_OUT`.
- The issued certificate's details: `Issuer`, `Subject`, `Serial`, `NotBefore`, `NotAfter`,
  `SignatureAlgorithm`, key usages; whether `GetCertificate` still answers
  `RequestInProgressException` for an issued certificate (the console's note says so).
- `ExportCertificate` on an exportable certificate: a certificate, chain and `ENCRYPTED PRIVATE
  KEY` that decrypts with the passphrase and matches the certificate's public key; refused for
  a certificate requested without `Export`. This decides whether idea 3 can work here.
- Email validation: status, `ValidationEmails`, and `ResendValidationEmail`.
- `ImportCertificate`: the parsed names, key algorithm, issuer and validity; `GetCertificate`
  returning the same PEM; reimport with `CertificateArn` keeping the ARN and changing
  `NotAfter`; a key that doesn't match refused; an expired certificate accepted.
- `RenewCertificate`: refused for imported and public certificates; for a private certificate
  from an ACM PCA root CA, whether `RenewalSummary` appears and moves on.
- Tags through both families of operations, and whether they agree.
- `UpdateCertificateOptions`, `Get/PutAccountConfiguration`.
- `SearchCertificates`: a filter by status, a DNS name containing a value, sorting by
  `NOT_AFTER`; the likeliest to be thin, being new.
- In use: an API Gateway v2 custom domain on the certificate; whether `InUseBy` and `InUse`
  name it, and whether `DeleteCertificate` then fails with `ResourceInUseException`.
- `RevokeCertificate`: refused for one never exported, and for the exported one `REVOKED` with
  `RevokedAt` and the reason.
- A stack's `AWS::CertificateManager::Certificate` with `DomainValidationOptions` naming a
  hosted zone (what the CDK's `fromDns(zone)` synthesizes): whether the emulator's
  CloudFormation writes the CNAMEs itself and waits for `ISSUED`, as AWS does.
- `DeleteCertificate` of every kind, then `ResourceNotFoundException`.

The probe script, to run again on a new release:

```sh
#!/usr/bin/env bash
# Probes ACM on a throwaway emulator: the core and common operations in a
# realistic order. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-acm.sh
# Needs openssl and jq. An aws CLI older than the release's model answers
# "Invalid choice" for the newest operations (SearchCertificates,
# ListCertificateDomainValidations, ExportCertificate); call those through the
# generic console instead.
set -uo pipefail

zone_name=probe.example.com
tmp="$(mktemp -d)"
acm() { aws acm "$@" --output json 2>&1; }
r53() { aws route53 "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }
status() {
  aws acm describe-certificate --certificate-arn "$1" --output json | jq -r .Certificate.Status
}
# Waits up to $2 seconds for certificate $1 to reach status $3.
wait_for() {
  for _ in $(seq 1 "$2"); do
    [ "$(status "$1")" = "$3" ] && { echo "reached $3"; return 0; }
    sleep 1
  done
  check "still $(status "$1") after $2 s, not $3"
}

step "A public hosted zone for the validation records"
zone="$(aws route53 create-hosted-zone --name "$zone_name" --caller-reference "probe-$$" \
  --output json | jq -r .HostedZone.Id)"
echo "zone $zone"

step "RequestCertificate: DNS, three names, EC key, tags, exportable"
arn="$(aws acm request-certificate --domain-name "www.$zone_name" \
  --subject-alternative-names "$zone_name" "*.$zone_name" --validation-method DNS \
  --key-algorithm EC_prime256v1 --tags Key=env,Value=probe --options Export=ENABLED \
  --output json | jq -r .CertificateArn)"
echo "$arn"

step "DescribeCertificate at once (AWS: the records take a few seconds to appear)"
acm describe-certificate --certificate-arn "$arn" --query 'Certificate.{Status:Status,Type:Type,
  Key:KeyAlgorithm,Options:Options,Renewal:RenewalEligibility,
  Records:DomainValidationOptions[].[DomainName,ValidationStatus,ResourceRecord.Name]}'
sleep 3
acm describe-certificate --certificate-arn "$arn" \
  --query 'Certificate.DomainValidationOptions[].[DomainName,ResourceRecord.Name,
  ResourceRecord.Value]'
check "the wildcard and its apex share one record name, as on AWS"

step "ListCertificates: by default (AWS: RSA keys only), with keyTypes, and paged"
acm list-certificates --query 'CertificateSummaryList[].[DomainName,Status,KeyAlgorithm]'
acm list-certificates --includes keyTypes=EC_prime256v1 \
  --query 'CertificateSummaryList[].[DomainName,Status,KeyAlgorithm,ExportOption,CreatedAt]'
check "the EC certificate is left out of the plain list, as AWS documents"

step "ListCertificateDomainValidations (new in 2026)"
acm list-certificate-domain-validations --certificate-arn "$arn"

step "Add the CNAMEs to the zone, then wait for ISSUED (AWS: up to 30 minutes)"
aws acm describe-certificate --certificate-arn "$arn" --output json |
  jq '{Changes: [.Certificate.DomainValidationOptions[].ResourceRecord
       | select(. != null) | {Name, Type, Value}] | unique_by(.Name)
       | map({Action: "UPSERT", ResourceRecordSet: {Name, Type, TTL: 300,
              ResourceRecords: [{Value}]}})}' >"$tmp/changes.json"
r53 change-resource-record-sets --hosted-zone-id "$zone" --change-batch "file://$tmp/changes.json"
start="$(date +%s)"
wait_for "$arn" 60 ISSUED
echo "took $(($(date +%s) - start)) s"
acm describe-certificate --certificate-arn "$arn" --query 'Certificate.{Status:Status,
  IssuedAt:IssuedAt,NotBefore:NotBefore,NotAfter:NotAfter,Issuer:Issuer,Subject:Subject,
  Serial:Serial,Signature:SignatureAlgorithm,KeyUsages:KeyUsages,
  ExtendedKeyUsages:ExtendedKeyUsages,Validations:DomainValidationOptions[].ValidationStatus}'

step "GetCertificate on the issued certificate (AWS: the PEM and its chain)"
acm get-certificate --certificate-arn "$arn" --query '{Certificate:Certificate}' | head -c 300; echo
check "an error such as RequestInProgressException means the release keeps no PEM for it"

step "ExportCertificate with a passphrase, then decrypt the key and match it"
printf 'probe-passphrase' >"$tmp/pass"
aws acm export-certificate --certificate-arn "$arn" --passphrase "fileb://$tmp/pass" \
  --output json >"$tmp/export.json" 2>&1 || cat "$tmp/export.json"
jq -r .Certificate "$tmp/export.json" >"$tmp/export-cert.pem" 2>/dev/null
jq -r .PrivateKey "$tmp/export.json" >"$tmp/export-key.pem" 2>/dev/null
head -1 "$tmp/export-key.pem"
openssl pkey -in "$tmp/export-key.pem" -passin "file:$tmp/pass" -pubout 2>&1 | sha256sum
openssl x509 -in "$tmp/export-cert.pem" -noout -pubkey 2>&1 | sha256sum
check "both hashes match, and the key reads ENCRYPTED PRIVATE KEY"
openssl x509 -in "$tmp/export-cert.pem" -noout -subject -issuer -dates -ext subjectAltName 2>&1

step "A certificate requested without Export: ExportCertificate (AWS: refused)"
plain="$(aws acm request-certificate --domain-name "api.$zone_name" --validation-method DNS \
  --output json | jq -r .CertificateArn)"
acm export-certificate --certificate-arn "$plain" --passphrase "fileb://$tmp/pass"

step "Names with no hosted zone: under example.com, and elsewhere"
nozone="$(aws acm request-certificate --domain-name www.nozone.example.com \
  --validation-method DNS --output json | jq -r .CertificateArn)"
other="$(aws acm request-certificate --domain-name www.probe-elsewhere.dev \
  --validation-method DNS --output json | jq -r .CertificateArn)"
sleep 3
acm describe-certificate --certificate-arn "$nozone" --query 'Certificate.[Status,FailureReason]'
acm describe-certificate --certificate-arn "$other" --query 'Certificate.[Status,FailureReason]'
check "what the current console's FAILED note says about reserved names"

step "Email validation, then ResendValidationEmail"
mail="$(aws acm request-certificate --domain-name "mail.$zone_name" --validation-method EMAIL \
  --output json | jq -r .CertificateArn)"
sleep 2
acm describe-certificate --certificate-arn "$mail" \
  --query 'Certificate.{Status:Status,Emails:DomainValidationOptions[].ValidationEmails}'
acm resend-validation-email --certificate-arn "$mail" --domain "mail.$zone_name" \
  --validation-domain "$zone_name"

step "ImportCertificate: a self-signed certificate with tags"
openssl req -x509 -newkey rsa:2048 -nodes -keyout "$tmp/key.pem" -out "$tmp/cert.pem" \
  -days 30 -subj "/CN=local.$zone_name" -addext "subjectAltName=DNS:local.$zone_name" 2>/dev/null
imported="$(aws acm import-certificate --certificate "fileb://$tmp/cert.pem" \
  --private-key "fileb://$tmp/key.pem" --tags Key=source,Value=openssl \
  --output json | jq -r .CertificateArn)"
acm describe-certificate --certificate-arn "$imported" --query 'Certificate.{Status:Status,
  Type:Type,Domain:DomainName,Names:SubjectAlternativeNames,Key:KeyAlgorithm,Issuer:Issuer,
  NotAfter:NotAfter,ImportedAt:ImportedAt,Renewal:RenewalEligibility,
  Origin:CertificateKeyPairOrigin}'
acm get-certificate --certificate-arn "$imported" --query Certificate | head -c 80; echo

step "Reimport in place with a new expiry (same ARN), then a mismatched key (AWS: refused)"
openssl req -x509 -key "$tmp/key.pem" -out "$tmp/cert2.pem" -days 90 \
  -subj "/CN=local.$zone_name" 2>/dev/null
acm import-certificate --certificate-arn "$imported" --certificate "fileb://$tmp/cert2.pem" \
  --private-key "fileb://$tmp/key.pem"
acm describe-certificate --certificate-arn "$imported" --query 'Certificate.NotAfter'
openssl genpkey -algorithm RSA -out "$tmp/other-key.pem" 2>/dev/null
acm import-certificate --certificate "fileb://$tmp/cert.pem" \
  --private-key "fileb://$tmp/other-key.pem"

step "An expired certificate imported (for expiry tests; AWS accepts it)"
openssl req -x509 -newkey rsa:2048 -nodes -keyout "$tmp/old-key.pem" -out "$tmp/old.pem" \
  -days 1 -subj "/CN=old.$zone_name" -not_after 20240101000000Z 2>/dev/null ||
  check "this openssl has no -not_after; skip"
[ -s "$tmp/old.pem" ] && acm import-certificate --certificate "fileb://$tmp/old.pem" \
  --private-key "fileb://$tmp/old-key.pem" --query CertificateArn

step "RenewCertificate on an imported and a public certificate (AWS: private only)"
acm renew-certificate --certificate-arn "$imported"
acm renew-certificate --certificate-arn "$arn"

step "A private certificate from an ACM PCA root CA on the instance, then renew it"
ca="$(aws acm-pca create-certificate-authority --certificate-authority-type ROOT \
  --certificate-authority-configuration \
  'KeyAlgorithm=RSA_2048,SigningAlgorithm=SHA256WITHRSA,Subject={CommonName=Probe Root}' \
  --output json | jq -r .CertificateAuthorityArn)"
sleep 2
aws acm-pca get-certificate-authority-csr --certificate-authority-arn "$ca" --output text \
  >"$tmp/ca.csr"
root="$(aws acm-pca issue-certificate --certificate-authority-arn "$ca" \
  --csr "fileb://$tmp/ca.csr" \
  --signing-algorithm SHA256WITHRSA --template-arn \
  arn:aws:acm-pca:::template/RootCACertificate/V1 --validity Value=365,Type=DAYS \
  --output json | jq -r .CertificateArn)"
sleep 2
aws acm-pca get-certificate --certificate-authority-arn "$ca" --certificate-arn "$root" \
  --output json | jq -r .Certificate >"$tmp/root.pem"
aws acm-pca import-certificate-authority-certificate --certificate-authority-arn "$ca" \
  --certificate "fileb://$tmp/root.pem" 2>&1
private="$(aws acm request-certificate --domain-name "internal.$zone_name" \
  --certificate-authority-arn "$ca" --output json | jq -r .CertificateArn)"
wait_for "$private" 20 ISSUED
acm describe-certificate --certificate-arn "$private" \
  --query 'Certificate.{Type:Type,CA:CertificateAuthorityArn,Renewal:RenewalEligibility}'
acm get-certificate --certificate-arn "$private" --query CertificateChain | head -c 80; echo
acm renew-certificate --certificate-arn "$private"
sleep 3
acm describe-certificate --certificate-arn "$private" --query 'Certificate.RenewalSummary'
check "RenewalSummary appears, and its status moves past PENDING_AUTO_RENEWAL"

step "Tags: the certificate operations, then TagResource and ListTagsForResource"
acm add-tags-to-certificate --certificate-arn "$arn" --tags Key=team,Value=x Key=env,Value=dev
acm list-tags-for-certificate --certificate-arn "$arn"
acm remove-tags-from-certificate --certificate-arn "$arn" --tags Key=team
acm tag-resource --resource-arn "$arn" --tags Key=via,Value=tag-resource
acm list-tags-for-resource --resource-arn "$arn"
check "both pairs read and write the same tags"

step "UpdateCertificateOptions: transparency logging off"
acm update-certificate-options --certificate-arn "$arn" \
  --options CertificateTransparencyLoggingPreference=DISABLED
acm describe-certificate --certificate-arn "$arn" --query 'Certificate.Options'

step "SearchCertificates: by status, by name, sorted by expiry"
acm search-certificates --filter-statement \
  '{"Filter":{"AcmCertificateMetadataFilter":{"Status":"ISSUED"}}}' \
  --query 'Results[].CertificateArn'
by_name="$(jq -nc --arg v "$zone_name" '{Filter: {X509AttributeFilter: {SubjectAlternativeName:
  {DnsName: {Value: $v, ComparisonOperator: "CONTAINS"}}}}}')"
acm search-certificates --filter-statement "$by_name" \
  --sort-by NOT_AFTER --sort-order ASCENDING --query 'Results[].CertificateArn'
check "the filter's shape against the model (SubjectAlternativeNameFilter) if refused"

step "Account configuration: expiry events"
acm get-account-configuration
acm put-account-configuration --expiry-events DaysBeforeExpiry=30 --idempotency-token probe
acm get-account-configuration

step "In use: an API Gateway v2 custom domain on the certificate, then DeleteCertificate"
aws apigatewayv2 create-domain-name --domain-name "www.$zone_name" \
  --domain-name-configurations "CertificateArn=$arn,EndpointType=REGIONAL" --output json 2>&1 |
  jq -c '.DomainNameConfigurations // .' 2>/dev/null
acm describe-certificate --certificate-arn "$arn" --query 'Certificate.InUseBy'
acm list-certificates --includes keyTypes=EC_prime256v1 \
  --query 'CertificateSummaryList[].[DomainName,InUse]'
acm delete-certificate --certificate-arn "$arn"
check "InUseBy names the domain, and the delete fails with ResourceInUseException"
aws apigatewayv2 delete-domain-name --domain-name "www.$zone_name" 2>&1

step "RevokeCertificate: a plain public one (AWS: only exported ones), then the exported one"
acm revoke-certificate --certificate-arn "$plain" --revocation-reason SUPERSEDED
acm revoke-certificate --certificate-arn "$arn" --revocation-reason SUPERSEDED
acm describe-certificate --certificate-arn "$arn" \
  --query 'Certificate.[Status,RevokedAt,RevocationReason]'

step "A stack's certificate: DomainValidationOptions with a hosted zone (as the CDK's fromDns)"
cat >"$tmp/stack.json" <<JSON
{"Resources": {"Cert": {"Type": "AWS::CertificateManager::Certificate", "Properties": {
  "DomainName": "stack.$zone_name", "ValidationMethod": "DNS",
  "DomainValidationOptions": [{"DomainName": "stack.$zone_name",
                               "HostedZoneId": "${zone#/hostedzone/}"}]}}},
 "Outputs": {"Arn": {"Value": {"Ref": "Cert"}}}}
JSON
aws cloudformation create-stack --stack-name probe-acm --template-body "file://$tmp/stack.json" \
  --output json 2>&1
aws cloudformation wait stack-create-complete --stack-name probe-acm 2>&1
aws cloudformation describe-stacks --stack-name probe-acm \
  --query 'Stacks[0].[StackStatus,Outputs[0].OutputValue]' --output json 2>&1
r53 list-resource-record-sets --hosted-zone-id "$zone" \
  --query "ResourceRecordSets[?Type=='CNAME'].Name"
check "CloudFormation wrote the validation CNAME itself and the certificate is ISSUED"
aws cloudformation delete-stack --stack-name probe-acm 2>&1
aws cloudformation wait stack-delete-complete --stack-name probe-acm 2>&1

step "ListCertificates paging: MaxItems 2 over every certificate"
page="$(aws acm list-certificates --max-items 2 --no-paginate --certificate-statuses \
  PENDING_VALIDATION ISSUED FAILED REVOKED EXPIRED --output json 2>&1)"
echo "$page" | jq -c '{n: (.CertificateSummaryList | length), NextToken}'
check "a NextToken at 2 of the six or more certificates"

step "Delete everything, then DescribeCertificate on a deleted one (AWS: ResourceNotFoundException)"
for c in $(aws acm list-certificates --includes keyTypes=RSA_2048,EC_prime256v1 \
  --certificate-statuses PENDING_VALIDATION ISSUED INACTIVE EXPIRED VALIDATION_TIMED_OUT \
  REVOKED FAILED --query 'CertificateSummaryList[].CertificateArn' --output text); do
  acm delete-certificate --certificate-arn "$c" >/dev/null
done
acm list-certificates --includes keyTypes=RSA_2048,EC_prime256v1 --query 'CertificateSummaryList'
acm describe-certificate --certificate-arn "$arn"
rm -rf "$tmp"
```

## Plan

### Operations

- **Core:** ListCertificates (with every key type), DescribeCertificate, RequestCertificate,
  DeleteCertificate (Certificates); GetCertificate, Route 53's ListHostedZones and
  ChangeResourceRecordSets (a certificate's page, as now).
- **Common:** ExportCertificate (a certificate's page), ImportCertificate (reimport over an
  imported certificate), AddTagsToCertificate, RemoveTagsFromCertificate,
  ListTagsForCertificate (as now), Route 53's CreateHostedZone (validation with no zone),
  RenewCertificate (Renew on a private certificate's page, kept from the first pass, though
  PCA didn't issue in the probe).
- **Left out:** RevokeCertificate, ResendValidationEmail, UpdateCertificateOptions, account
  configuration (rare locally). They stay in the generic console.

### Workflows

- Copy what a stack or app needs: the ARN on every row and the page, the ID, each validation
  record's name and value, the PEM and chain.
- Get a requested certificate issued: "Add the records to Route 53"; when no public zone
  answers a name, offer to create the zone for its parent domain first, then add them; link to
  the zone. The page polls while `PENDING_VALIDATION` (as now).
- Take the material out: request with "Allow export"; Export with a passphrase shows the
  certificate, chain and encrypted key, each with copy, and the openssl line that decrypts the
  key.
- Test a new expiry: reimport over an imported certificate (same ARN).
- Find and reset: filter by domain and status; pick several and delete; delete every failed or
  timed-out request at once. Columns add key algorithm and expiry.
- See where a certificate is used: In use by as links to the CloudFront distribution or API
  Gateway domain on the instance.
- Read what AWS shows: subject, serial, signature algorithm, key usages and extended key usages.

### Layouts

A. **Keep the list and the certificate's page, extended (recommended).** `/acm` and
   `/acm/$certificate` stay (one page in the left panel, so they are siblings already). The
   list gains a filter, checkboxes and Delete failed; the page gains copy buttons, Export,
   Reimport, the zone offer, links and the extra details.

```
ACM / www.example.com  ISSUED                       [Export] [Delete]
arn:aws:acm:…:certificate/2e7b… [copy]
Details: subject CN=www.example.com · ECDSA P-256 · SHA256WITHECDSA · not after 2028-01-18
In use by: api.example.com (API Gateway) →
Validation: _x1.example.com CNAME _y1.acm-validations.aws [copy][copy]  [Add the records to Route 53]
Certificate (PEM) [copy] · Chain [copy]
```

B. **Tabs on the certificate's page** (Details, Validation, Material, Tags). Tidier, but
   validation and the material are the two things people come for, and tabs hide one behind
   the other.

### Decision

Layout A, Claude's call (delegated by Andrew, 2026-12-19). Generating a throwaway self-signed
certificate (idea 7) needs X.509 code in the renderer or the engine, a new engine method or a
dependency: left out, to ask Andrew first. No new term; `@aws-sdk/client-acm` was already a
dev dependency.

## Build

Built 2026-12-19, layout A.

- `features/acm/acm-data.ts`: the list's filter, leftover requests (failed, timed out), what an
  "in use by" ARN links to (a CloudFront distribution), and the hosted zones validation still
  needs (one per validated domain with no public zone).
- `api/acm/client.ts`: key algorithm in the list; subject, signature algorithm, key usages,
  extended key usages and the export option in the details; EC_secp384r1 and "Allow export" on
  request; ExportCertificate with a passphrase; reimport over an imported certificate; creating
  the missing zones before adding validation records.
- `certificate-page.tsx`: copy buttons (ARN, ID, each record's name and value, the PEM and chain),
  the new details, In use by as links, "Create zone … and add the records" when a name has no
  zone, Export (`export-dialog.tsx`: certificate, chain, encrypted key, the openssl line) and
  Reimport (`import-certificate-dialog.tsx` with the ARN). The PEM note no longer says the
  release keeps no text (the probe shows it does).
- `certificates-page.tsx`: filter by domain and status, checkboxes and Delete selected, Delete
  failed and timed out, the key algorithm column, copy ARN.
- Tests: `test/acm-data.test.ts`, `test/acm-map.test.ts`. Smoke: request with Allow export, add
  the records, issued, Export shows an encrypted key.

Left for the next iteration:

- A throwaway self-signed certificate to import (needs X.509 code: ask first).
- Private certificates from ACM PCA, once the release issues them; API Gateway domains as links.

## Iterations

- 2026-12-19: iteration 2 (layout A), after the probe. Claude's call (review delegated).
