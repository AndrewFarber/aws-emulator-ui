# DynamoDB console (`dynamodb`)

Status: done (iteration 1)
Release: 1.0.1296 · Category: Database · Custom console: Tables (`/dynamodb/tables`), a table's
page (`/dynamodb/tables/$table`: Items, Indexes, Settings, Tags) and the PartiQL editor
(`/dynamodb/partiql`)

## Research

### Model

62 operations, all 62 implemented (JSON 1.0, API 2012-08-10). The model binds no model
resources; tables are addressed by name (`TableName`), tags and resource policies by ARN.
Nothing a console wants is not implemented.

The nouns that matter for a console:

- Table: `CreateTable`, `DescribeTable`, `ListTables` (paged by `ExclusiveStartTableName`, 100
  a page), `UpdateTable` (indexes, billing, stream, deletion protection), `DeleteTable`
- Item: `PutItem`, `GetItem`, `UpdateItem`, `DeleteItem`; `Query` and `Scan` (both paged by
  `LastEvaluatedKey`); the batch and transaction forms (`BatchWriteItem` with 25 requests,
  `BatchGetItem`, `TransactWriteItems`, `TransactGetItems`)
- Statement: `ExecuteStatement`, `BatchExecuteStatement`, `ExecuteTransaction` (PartiQL)
- TimeToLive: `DescribeTimeToLive`, `UpdateTimeToLive`
- ContinuousBackup: `DescribeContinuousBackups`, `UpdateContinuousBackups` (point-in-time
  recovery); Backup, TableFromBackup, TableToPointInTime, Export, Import
- Tags: `ListTagsOfResource`, `TagResource`, `UntagResource`
- Production-only or rare here: global tables and their settings, replica auto scaling,
  contributor insights, Kinesis streaming destinations, limits, endpoints, resource policies,
  bulk operations, vector search

Items are DynamoDB JSON: every value an object naming its type (`{"S": "Ann"}`, `{"N": "42"}`,
`SS`, `NS`, `BS`, `B` as base64, `M`, `L`, `NULL`, `BOOL`). A stream's records are read through
a separate service, DynamoDB Streams (`dynamodbstreams`, 4 operations, all implemented).

Resource types: `AWS::DynamoDB::Table` and `AWS::DynamoDB::GlobalTable`, both created.

### Usage

AWS publishes no per-operation usage, so these tiers rest on proxies (gathered 2026-12-19):
GitHub code search counts, AWS's SDK code examples, and what the CDK's constructs create.

| Operation (`<Op>Command`, TypeScript) | Hits | DocumentClient form (with `@aws-sdk/lib-dynamodb`) | Hits |
| --- | --- | --- | --- |
| QueryCommand | 45,824 (with lib-dynamodb's and other services') | QueryCommand | 18,496 |
| ScanCommand | 21,344 (the same) | ScanCommand | 8,912 |
| PutItemCommand | 6,576 | PutCommand | 22,560 |
| GetItemCommand | 6,016 | GetCommand | 21,856 |
| UpdateItemCommand | 4,264 | UpdateCommand | 15,200 |
| CreateTableCommand | 3,992 | DeleteCommand | 9,616 |
| DeleteItemCommand | 3,016 | | |
| DescribeTableCommand | 2,432 | | |
| DeleteTableCommand | 1,620 | | |
| ListTablesCommand | 1,316 | | |
| TransactWriteItemsCommand | 1,036 | | |
| BatchWriteItemCommand | 960 | | |
| ExecuteStatementCommand | 922 | | |
| BatchGetItemCommand | 634 | | |
| UpdateTableCommand | 616 | | |
| UpdateTimeToLiveCommand | 326 | | |
| CreateBackupCommand | 276 | | |
| ExportTableToPointInTimeCommand | 81 | | |

Where code imports lib-dynamodb, the DocumentClient's forms outnumber the raw item commands
three or four to one: people mostly write plain JSON, not DynamoDB JSON.

- **AWS's SDK examples** (JavaScript v3,
  [code library](https://docs.aws.amazon.com/code-library/latest/ug/javascript_3_dynamodb_code_examples.html)):
  actions for BatchExecuteStatement, BatchGetItem, BatchWriteItem, CreateTable, DeleteItem,
  DeleteTable, DescribeTable, DescribeTimeToLive, ExecuteStatement, GetItem, ListTables,
  PutItem, Query, Scan, UpdateItem, UpdateTimeToLive; scenarios on TTL, PartiQL INSERT and
  DELETE, and advanced queries. None for transactions, backups or exports.
- **The CDK** ([aws_dynamodb readme](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_dynamodb-readme.html)):
  `TableV2`, the recommended construct, makes an `AWS::DynamoDB::GlobalTable` even for one
  region, on demand by default, `RETAIN` on removal. `Table` makes an `AWS::DynamoDB::Table`,
  provisioned at 5 and 5 by default; its `replicationRegions` add a `Custom::DynamoDBReplica`
  per region (strip removes them). Both: `timeToLiveAttribute`, GSIs and LSIs, streams,
  point-in-time recovery, deletion protection, table class, encryption. Lambda's
  `DynamoEventSource` reads the stream through an event source mapping.

Tiers:

- **Core:** Scan, Query, GetItem, PutItem, DeleteItem, ListTables, DescribeTable, CreateTable,
  DeleteTable
- **Common:** UpdateItem (the editor writes whole items with PutItem instead), BatchWriteItem
  (emptying a table), ExecuteStatement, UpdateTimeToLive and DescribeTimeToLive, UpdateTable
  (stream, deletion protection), tags, point-in-time recovery
- **Rare or production-only:** backups, restores, exports and imports (S3), global tables,
  contributor insights, Kinesis destinations, limits, resource policies, bulk operations,
  vector search

### Use cases

Most frequent first, for a person running the emulator locally:

1. See what a deployed stack's table holds after their code or a test ran: scan it, query one
   partition, open an item.
2. Seed test data: create or paste items, duplicate one with another key.
3. Find items by a key or an attribute, often a reserved word (`status`, `name`, `total`).
4. Fix or delete one item to try a code path again.
5. Reset between runs: delete every item and keep the table.
6. Check what a stack set up: key, indexes, stream, TTL, capacity mode.
7. Run a PartiQL statement copied from code or docs.
8. Check that TTL would expire items (their code writes expiries).

### How AWS presents it

From the developer guide's getting-started and console pages (via the research agent's reading
of `getting-started-step-{1..6}`, `ql-gettingstarted`, `WorkingWithTables.Basics`; some
details from search snippets, marked unverified there):

- **Navigation:** Tables, Explore items, PartiQL editor (also Dashboard, Backups, Exports to S3,
  Imports from S3, Reserved capacity, Settings, DAX).
- **Tables list:** name, status, partition and sort keys, indexes, deletion protection, capacity
  mode, size, table class (unverified); delete by checkbox.
- **A table's tabs:** Overview, Indexes, Monitor, Global tables, Backups, Exports and streams,
  Additional settings (capacity, TTL, encryption, tags, deletion protection).
- **Explore items:** a Scan or query toggle, a table-or-index picker, the partition key value
  and a sort key condition, filters (attribute, type, condition, value), sort descending,
  attribute projection; "Items returned" 50 at a time; Create item; Actions (edit, duplicate,
  delete, download as CSV). Items open in a form view or a JSON view with a "View DynamoDB
  JSON" switch.
- **PartiQL editor:** pick a table and "Query table" pre-fills a SELECT; results as a table or
  JSON.
- **Create table:** name, partition and sort keys with types, then default or customized
  settings.

### How others present it

- **NoSQL Workbench** ([docs](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/workbench.html)):
  connects to a local endpoint; an operation builder for every item and table call with
  "Generate code" in several languages and saved operations; PartiQL with typed parameters;
  facets showing items by entity type. Worth taking: code from a built call (later).
- **Dynobase** ([site](https://dynobase.dev/)): an editable grid with staged changes and a diff;
  a key and filter builder that picks Query or Scan itself and warns before a scan; export JSON
  or CSV; truncate a table; history. Worth taking: truncate (as Delete all items), the warning
  that a scan reads everything.
- **dynamodb-admin** ([repo](https://github.com/aaronshaf/dynamodb-admin)): a web UI for DynamoDB
  Local: tables, scan and query with per-attribute filters, an item editor, TTL, purge a table.
  Worth taking: purge.
- **LocalStack** ([docs](https://docs.localstack.cloud/aws/services/dynamodb/)): a resource
  browser with items and PartiQL, and an endpoint that deletes TTL-expired items on demand,
  since emulators expire lazily. Worth taking: delete expired items now.
- **Firestore and Bigtable Studio** (Google Cloud): a clause-by-clause query builder, a flag on
  full scans, copy results as CSV, TSV or JSON. Worth taking: copy results as JSON.
- **Cosmos DB Data Explorer** (Azure): columns chosen from item properties, filter history, a
  cost ceiling on queries.

### Probe

Run 2026-12-19 on 1.0.1296 (the scripts below). Results:

- **Tables:** `CREATING`, then `ACTIVE` within a second, with the GSI, LSI and stream as asked
  (`LatestStreamArn` set). A second CreateTable of the name is `ResourceInUseException`.
  ListTables pages (`--limit 1` gives `LastEvaluatedTableName`; 100 a page past 105 tables).
  DeleteTable answers `DELETING` and the table is gone two seconds later. Deletion protection
  refuses DeleteTable (`ValidationException`) as AWS does. Billing switches to provisioned.
- **`ItemCount` and `TableSizeBytes` stay 0** however many items are written (AWS refreshes them
  about every six hours). A console must count with `Scan` `Select: COUNT`.
- **Items:** every attribute type round-trips; condition failures are
  `ConditionalCheckFailedException`; a missing or mistyped key is a `ValidationException`
  naming it. UpdateItem's `SET`, `ADD` to a set, `REMOVE`, `list_append`, `if_not_exists`
  and `ReturnValues` behave as AWS. **Reserved words are refused** in every expression
  (`total`, `lines`, `status`), as AWS does: a console must name attributes through
  placeholders.
- **Query and Scan:** key conditions with `begins_with` and `BETWEEN`, descending order,
  `Limit` with `LastEvaluatedKey` and `ExclusiveStartKey`, `Count` against `ScannedCount`
  with a filter, `Select: COUNT`, segments, a GSI and an LSI (KEYS_ONLY gives the keys and
  the index's sort key only), a sparse GSI scan (5 of 7): all as AWS. A scan stops at 1 MB
  (1,039 items of 1 KB, then `LastEvaluatedKey`).
- **Batch and transactions:** BatchWriteItem takes 25 and refuses 26; BatchGetItem across
  tables; TransactWriteItems rolls back with `CancellationReasons`; TransactGetItems works.
- **PartiQL:** SELECT with WHERE, parameters, from an index, with `Limit` and `NextToken`;
  INSERT, UPDATE, DELETE; a syntax error is a `ValidationException`; BatchExecuteStatement and
  ExecuteTransaction work.
- **A GSI added to a table that has items stays empty:** UpdateTable leaves the table
  `UPDATING` for about 2 s and the index `CREATING` for about 4 s, then `ACTIVE`, but a query on
  it finds nothing written before it existed. AWS backfills. A TTL change right after is
  refused while the table is `UPDATING` (AWS does the same).
- **TTL never deletes:** UpdateTimeToLive gives `ENABLING`, then `ENABLED`; items whose expiry
  is in 1970 were still there after 60 s (AWS deletes within days, so this isn't wrong, but
  it never happens here).
- **Streams:** DynamoDB Streams describes the stream (one shard) and returns every change as
  INSERT, MODIFY and REMOVE records with keys and images.
- **Backups:** CreateBackup is `CREATING`, then `AVAILABLE`; restoring from it and to a point in
  time both create the table, **with no items** (AWS restores the data). Exports to S3
  complete and write `manifest-summary.json` and a gzipped data file.
- Errors come back with the code and message the console shows (`ResourceNotFoundException`:
  "Requested resource not found").

The probe scripts, to run again on a new release (they need `jq`):

```sh
#!/usr/bin/env bash
# Probes DynamoDB on a throwaway emulator: the core and common operations in a
# realistic order. Run with:
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-dynamodb.sh
set -uo pipefail

t=probe-orders
ddb() { aws dynamodb "$@" --output json 2>&1; }
step() { printf '\n== %s\n' "$*"; }
check() { printf 'CHECK: %s\n' "$*"; }

step "CreateTable: pk/sk, a GSI, an LSI, a stream, on demand"
ddb create-table --table-name "$t" \
  --attribute-definitions AttributeName=pk,AttributeType=S AttributeName=sk,AttributeType=S \
    AttributeName=status,AttributeType=S AttributeName=total,AttributeType=N \
  --key-schema AttributeName=pk,KeyType=HASH AttributeName=sk,KeyType=RANGE \
  --global-secondary-indexes 'IndexName=byStatus,KeySchema=[{AttributeName=status,KeyType=HASH},{AttributeName=sk,KeyType=RANGE}],Projection={ProjectionType=ALL}' \
  --local-secondary-indexes 'IndexName=byTotal,KeySchema=[{AttributeName=pk,KeyType=HASH},{AttributeName=total,KeyType=RANGE}],Projection={ProjectionType=KEYS_ONLY}' \
  --stream-specification StreamEnabled=true,StreamViewType=NEW_AND_OLD_IMAGES \
  --billing-mode PAY_PER_REQUEST --tags Key=env,Value=probe |
  jq '.TableDescription | {TableStatus, TableArn, LatestStreamArn, BillingModeSummary}'
for _ in 1 2 3 4 5; do
  s="$(aws dynamodb describe-table --table-name "$t" --query Table.TableStatus --output text)"
  echo "status: $s"; [ "$s" = ACTIVE ] && break; sleep 1
done
ddb describe-table --table-name "$t" | jq '.Table | {ItemCount, TableSizeBytes, CreationDateTime,
  GSI: [.GlobalSecondaryIndexes[]? | {IndexName, IndexStatus, ItemCount}],
  LSI: [.LocalSecondaryIndexes[]? | {IndexName, ItemCount}], StreamSpecification, DeletionProtectionEnabled, TableClassSummary}'

step "CreateTable twice: AWS says ResourceInUseException"
ddb create-table --table-name "$t" --attribute-definitions AttributeName=pk,AttributeType=S \
  --key-schema AttributeName=pk,KeyType=HASH --billing-mode PAY_PER_REQUEST | head -3

step "ListTables with Limit 1 and paging"
for n in a b c; do
  aws dynamodb create-table --table-name "probe-$n" --attribute-definitions AttributeName=id,AttributeType=S \
    --key-schema AttributeName=id,KeyType=HASH --billing-mode PAY_PER_REQUEST >/dev/null
done
ddb list-tables --limit 1 --no-paginate
check "AWS: one name and LastEvaluatedTableName"

step "PutItem, every attribute type"
ddb put-item --table-name "$t" --item '{"pk":{"S":"CUST#1"},"sk":{"S":"ORDER#001"},"status":{"S":"open"},
  "total":{"N":"42.50"},"paid":{"BOOL":false},"note":{"NULL":true},"tags":{"SS":["a","b"]},
  "qty":{"NS":["1","2"]},"blob":{"B":"aGVsbG8="},"lines":{"L":[{"M":{"sku":{"S":"X1"},"n":{"N":"2"}}}]},
  "addr":{"M":{"city":{"S":"Oslo"}}},"ttl":{"N":"1"}}' --return-consumed-capacity TOTAL
for i in 002 003 004 005; do
  aws dynamodb put-item --table-name "$t" --item "{\"pk\":{\"S\":\"CUST#1\"},\"sk\":{\"S\":\"ORDER#$i\"},\"status\":{\"S\":\"shipped\"},\"total\":{\"N\":\"$((10#$i * 10))\"}}"
done
aws dynamodb put-item --table-name "$t" --item '{"pk":{"S":"CUST#2"},"sk":{"S":"PROFILE"},"name":{"S":"Ann"}}'

step "PutItem with a failing condition: ConditionalCheckFailedException, ReturnValuesOnConditionCheckFailure"
ddb put-item --table-name "$t" --item '{"pk":{"S":"CUST#1"},"sk":{"S":"ORDER#001"}}' \
  --condition-expression 'attribute_not_exists(pk)' --return-values-on-condition-check-failure ALL_OLD | head -5

step "PutItem missing the sort key / wrong key type: ValidationException"
ddb put-item --table-name "$t" --item '{"pk":{"S":"x"}}' | head -2
ddb put-item --table-name "$t" --item '{"pk":{"N":"1"},"sk":{"S":"x"}}' | head -2

step "GetItem, ConsistentRead, ProjectionExpression with a name placeholder"
ddb get-item --table-name "$t" --key '{"pk":{"S":"CUST#1"},"sk":{"S":"ORDER#001"}}' --consistent-read |
  jq -c '.Item | keys'
ddb get-item --table-name "$t" --key '{"pk":{"S":"CUST#1"},"sk":{"S":"ORDER#001"}}' \
  --projection-expression '#s, addr.city, #l[0].sku' --expression-attribute-names '{"#s":"status","#l":"lines"}'
step "GetItem of a missing key: no Item"
ddb get-item --table-name "$t" --key '{"pk":{"S":"nope"},"sk":{"S":"x"}}'

step "UpdateItem: SET, ADD, REMOVE, list_append, if_not_exists, ReturnValues UPDATED_NEW"
ddb update-item --table-name "$t" --key '{"pk":{"S":"CUST#1"},"sk":{"S":"ORDER#001"}}' \
  --update-expression 'SET #s = :s, #t = #t + :d, #l = list_append(#l, :l), seen = if_not_exists(seen, :z) ADD tags :t REMOVE note' \
  --expression-attribute-names '{"#s":"status","#t":"total","#l":"lines"}' \
  --expression-attribute-values '{":s":{"S":"paid"},":d":{"N":"7.5"},":l":{"L":[{"S":"extra"}]},":z":{"N":"0"},":t":{"SS":["c"]}}' \
  --return-values UPDATED_NEW
step "UpdateItem of a new key creates it"
ddb update-item --table-name "$t" --key '{"pk":{"S":"CUST#3"},"sk":{"S":"PROFILE"}}' \
  --update-expression 'SET #n = :n' --expression-attribute-names '{"#n":"name"}' \
  --expression-attribute-values '{":n":{"S":"Bo"}}' --return-values ALL_NEW | jq -c .Attributes

step "Query: key condition, begins_with, descending, Limit 2 and LastEvaluatedKey"
ddb query --table-name "$t" --key-condition-expression 'pk = :p AND begins_with(sk, :o)' \
  --expression-attribute-values '{":p":{"S":"CUST#1"},":o":{"S":"ORDER#"}}' \
  --no-scan-index-forward --limit 2 --no-paginate | jq '{Count, ScannedCount, keys: [.Items[].sk.S], LastEvaluatedKey}'
lek="$(aws dynamodb query --table-name "$t" --key-condition-expression 'pk = :p' \
  --expression-attribute-values '{":p":{"S":"CUST#1"}}' --limit 2 --no-paginate --output json | jq -c .LastEvaluatedKey)"
ddb query --table-name "$t" --key-condition-expression 'pk = :p' \
  --expression-attribute-values '{":p":{"S":"CUST#1"}}' --limit 2 --exclusive-start-key "$lek" --no-paginate |
  jq -c '[.Items[].sk.S]'
step "Query with a FilterExpression: Count vs ScannedCount"
ddb query --table-name "$t" --key-condition-expression 'pk = :p' --filter-expression '#t > :m' --expression-attribute-names '{"#t":"total"}' \
  --expression-attribute-values '{":p":{"S":"CUST#1"},":m":{"N":"25"}}' | jq '{Count, ScannedCount}'
step "Query the GSI and the LSI"
ddb query --table-name "$t" --index-name byStatus --key-condition-expression '#s = :s' \
  --expression-attribute-names '{"#s":"status"}' --expression-attribute-values '{":s":{"S":"shipped"}}' |
  jq '{Count, keys: [.Items[].sk.S]}'
ddb query --table-name "$t" --index-name byTotal --key-condition-expression 'pk = :p AND #t BETWEEN :a AND :b' --expression-attribute-names '{"#t":"total"}' \
  --expression-attribute-values '{":p":{"S":"CUST#1"},":a":{"N":"20"},":b":{"N":"40"}}' |
  jq '{Count, items: [.Items[] | keys]}'
check "AWS: LSI KEYS_ONLY gives pk, sk, total only"
step "Query with a non-key attribute in the key condition: ValidationException"
ddb query --table-name "$t" --key-condition-expression '#t = :t' --expression-attribute-names '{"#t":"total"}' \
  --expression-attribute-values '{":t":{"N":"1"}}' | head -2
step "Query Select COUNT"
ddb query --table-name "$t" --key-condition-expression 'pk = :p' --select COUNT \
  --expression-attribute-values '{":p":{"S":"CUST#1"}}'

step "Scan: whole table, Limit 3 paging, filter with contains and attribute_exists, Segment"
ddb scan --table-name "$t" | jq '{Count, ScannedCount}'
ddb scan --table-name "$t" --limit 3 --no-paginate | jq '{Count, LastEvaluatedKey}'
ddb scan --table-name "$t" --filter-expression 'contains(tags, :a) OR attribute_exists(#n)' \
  --expression-attribute-names '{"#n":"name"}' --expression-attribute-values '{":a":{"S":"a"}}' |
  jq '{Count, ScannedCount}'
ddb scan --table-name "$t" --total-segments 2 --segment 0 | jq '{Count}'
ddb scan --table-name "$t" --index-name byStatus | jq '{Count}'
check "AWS: index scan skips items without status (sparse index): 5 of 7"

step "BatchWriteItem 25 puts and a delete; 26 is a ValidationException"
req="$(jq -nc --arg t "$t" '{($t): ([range(0;24)] | map({PutRequest:{Item:{pk:{S:"BULK"},sk:{S:("I#"+(.|tostring))},n:{N:(.|tostring)}}}})) + [{DeleteRequest:{Key:{pk:{S:"CUST#2"},sk:{S:"PROFILE"}}}}]}')"
ddb batch-write-item --request-items "$req"
req26="$(jq -nc --arg t "$t" '{($t): [range(0;26)] | map({PutRequest:{Item:{pk:{S:"B2"},sk:{S:(.|tostring)}}}})}')"
ddb batch-write-item --request-items "$req26" | head -2

step "BatchGetItem across two tables, with a missing key"
aws dynamodb put-item --table-name probe-a --item '{"id":{"S":"1"}}'
ddb batch-get-item --request-items "{\"$t\":{\"Keys\":[{\"pk\":{\"S\":\"BULK\"},\"sk\":{\"S\":\"I#1\"}},{\"pk\":{\"S\":\"nope\"},\"sk\":{\"S\":\"x\"}}]},\"probe-a\":{\"Keys\":[{\"id\":{\"S\":\"1\"}}]}}" |
  jq '{counts: (.Responses | map_values(length)), UnprocessedKeys}'

step "TransactWriteItems: one put, one update, one failing condition check -> TransactionCanceledException with reasons"
ddb transact-write-items --transact-items "[
 {\"Put\":{\"TableName\":\"$t\",\"Item\":{\"pk\":{\"S\":\"TX\"},\"sk\":{\"S\":\"1\"}}}},
 {\"Update\":{\"TableName\":\"$t\",\"Key\":{\"pk\":{\"S\":\"CUST#1\"},\"sk\":{\"S\":\"ORDER#002\"}},\"UpdateExpression\":\"SET flagged = :t\",\"ExpressionAttributeValues\":{\":t\":{\"BOOL\":true}}}},
 {\"ConditionCheck\":{\"TableName\":\"$t\",\"Key\":{\"pk\":{\"S\":\"CUST#1\"},\"sk\":{\"S\":\"ORDER#003\"}},\"ConditionExpression\":\"#s = :x\",\"ExpressionAttributeNames\":{\"#s\":\"status\"},\"ExpressionAttributeValues\":{\":x\":{\"S\":\"never\"}}}}]" | head -8
ddb get-item --table-name "$t" --key '{"pk":{"S":"TX"},"sk":{"S":"1"}}' | jq -c '.Item // "rolled back"'
step "TransactWriteItems succeeding, then TransactGetItems"
ddb transact-write-items --transact-items "[{\"Put\":{\"TableName\":\"$t\",\"Item\":{\"pk\":{\"S\":\"TX\"},\"sk\":{\"S\":\"2\"}}}}]"
ddb transact-get-items --transact-items "[{\"Get\":{\"TableName\":\"$t\",\"Key\":{\"pk\":{\"S\":\"TX\"},\"sk\":{\"S\":\"2\"}}}}]" | jq -c .

step "PartiQL: ExecuteStatement SELECT with WHERE, INSERT, UPDATE, DELETE; paging"
ddb execute-statement --statement "SELECT pk, sk, total FROM \"$t\" WHERE pk = 'CUST#1' AND total > 15" | jq -c '[.Items[].sk.S]'
ddb execute-statement --statement "INSERT INTO \"$t\" VALUE {'pk': 'PQ', 'sk': '1', 'v': 5}"
ddb execute-statement --statement "UPDATE \"$t\" SET v = 6 WHERE pk = 'PQ' AND sk = '1'"
ddb execute-statement --statement "SELECT * FROM \"$t\" WHERE pk = ?" --parameters '[{"S":"PQ"}]' | jq -c '.Items'
ddb execute-statement --statement "SELECT * FROM \"$t\".\"byStatus\" WHERE status = 'shipped'" | jq '.Items | length'
ddb execute-statement --statement "SELECT * FROM \"$t\"" --limit 5 | jq '{n: (.Items | length), NextToken: (.NextToken != null)}'
ddb execute-statement --statement "DELETE FROM \"$t\" WHERE pk = 'PQ' AND sk = '1'"
ddb execute-statement --statement "FROM nonsense SELECT" | head -2
step "BatchExecuteStatement and ExecuteTransaction"
ddb batch-execute-statement --statements "[{\"Statement\":\"SELECT * FROM \\\"$t\\\" WHERE pk = 'TX' AND sk = '2'\"}]" | jq -c '.Responses[0] | keys'
ddb execute-transaction --transact-statements "[{\"Statement\":\"INSERT INTO \\\"$t\\\" VALUE {'pk':'PT','sk':'1'}\"}]"

step "Item count and size in DescribeTable after writes (AWS updates about every 6 hours)"
ddb describe-table --table-name "$t" | jq '.Table | {ItemCount, TableSizeBytes, gsi: [.GlobalSecondaryIndexes[]?.ItemCount]}'

step "TTL: UpdateTimeToLive, DescribeTimeToLive; is the item with ttl=1 (1970) deleted?"
ddb update-time-to-live --table-name "$t" --time-to-live-specification Enabled=true,AttributeName=ttl
ddb describe-time-to-live --table-name "$t"
sleep 3
aws dynamodb get-item --table-name "$t" --key '{"pk":{"S":"CUST#1"},"sk":{"S":"ORDER#001"}}' --output json | jq -c '.Item.ttl // "gone"'
ddb describe-time-to-live --table-name "$t" | jq -c .

step "UpdateTable: add a GSI (backfill), change billing, deletion protection"
ddb update-table --table-name "$t" --attribute-definitions AttributeName=n,AttributeType=N \
  --global-secondary-index-updates '[{"Create":{"IndexName":"byN","KeySchema":[{"AttributeName":"pk","KeyType":"HASH"},{"AttributeName":"n","KeyType":"RANGE"}],"Projection":{"ProjectionType":"ALL"}}}]' |
  jq '.TableDescription | {TableStatus, gsi: [.GlobalSecondaryIndexes[] | {IndexName, IndexStatus, Backfilling}]}'
sleep 2
ddb describe-table --table-name "$t" | jq '.Table | {TableStatus, gsi: [.GlobalSecondaryIndexes[] | {IndexName, IndexStatus}]}'
ddb query --table-name "$t" --index-name byN --key-condition-expression 'pk = :p AND n < :n' \
  --expression-attribute-values '{":p":{"S":"BULK"},":n":{"N":"3"}}' | jq '.Count'
check "AWS: backfilled, 3 (0,1,2)"
ddb update-table --table-name "$t" --deletion-protection-enabled | jq '.TableDescription.DeletionProtectionEnabled'
ddb delete-table --table-name "$t" | head -2
ddb update-table --table-name "$t" --no-deletion-protection-enabled | jq '.TableDescription.DeletionProtectionEnabled'
ddb update-table --table-name probe-b --billing-mode PROVISIONED --provisioned-throughput ReadCapacityUnits=5,WriteCapacityUnits=5 |
  jq '.TableDescription | {BillingModeSummary, ProvisionedThroughput}'

step "Streams: the stream's records through DynamoDB Streams"
arn="$(aws dynamodb describe-table --table-name "$t" --query Table.LatestStreamArn --output text)"
echo "stream: $arn"
aws dynamodbstreams describe-stream --stream-arn "$arn" --output json 2>&1 | jq '.StreamDescription | {StreamStatus, StreamViewType, shards: (.Shards | length)}'
shard="$(aws dynamodbstreams describe-stream --stream-arn "$arn" --query 'StreamDescription.Shards[0].ShardId' --output text 2>/dev/null)"
it="$(aws dynamodbstreams get-shard-iterator --stream-arn "$arn" --shard-id "$shard" --shard-iterator-type TRIM_HORIZON --query ShardIterator --output text 2>&1)"
aws dynamodbstreams get-records --shard-iterator "$it" --output json 2>&1 |
  jq '{n: (.Records | length), events: ([.Records[].eventName] | group_by(.) | map({(.[0]): length}) | add), first: .Records[0].dynamodb | keys}'
aws dynamodbstreams list-streams --output json 2>&1 | jq -c '[.Streams[].TableName]'

step "Tags"
ddb list-tags-of-resource --resource-arn "$(aws dynamodb describe-table --table-name "$t" --query Table.TableArn --output text)"

step "PITR, backups, restore, export to S3"
ddb update-continuous-backups --table-name "$t" --point-in-time-recovery-specification PointInTimeRecoveryEnabled=true | jq -c .
ddb describe-continuous-backups --table-name "$t" | jq -c '.ContinuousBackupsDescription.PointInTimeRecoveryDescription'
bk="$(aws dynamodb create-backup --table-name "$t" --backup-name probe-backup --query BackupDetails.BackupArn --output text 2>&1)"
echo "backup: $bk"
ddb list-backups --table-name "$t" | jq -c '[.BackupSummaries[] | {BackupName, BackupStatus, BackupSizeBytes}]'
ddb restore-table-from-backup --target-table-name probe-restored --backup-arn "$bk" | jq -c '.TableDescription | {TableStatus, RestoreSummary}'
sleep 2
ddb scan --table-name probe-restored --select COUNT | jq -c .
aws s3api create-bucket --bucket probe-exports >/dev/null 2>&1
ex="$(aws dynamodb export-table-to-point-in-time --table-arn "$(aws dynamodb describe-table --table-name "$t" --query Table.TableArn --output text)" \
  --s3-bucket probe-exports --export-format DYNAMODB_JSON --query ExportDescription.ExportArn --output text 2>&1)"
echo "export: $ex"; sleep 3
ddb describe-export --export-arn "$ex" | jq -c '.ExportDescription | {ExportStatus, ItemCount, ExportManifest}'
aws s3 ls --recursive s3://probe-exports 2>&1 | head -5

step "Resource policy"
ddb get-resource-policy --resource-arn "$(aws dynamodb describe-table --table-name "$t" --query Table.TableArn --output text)" | head -3

step "DeleteTable: DELETING, then gone"
ddb delete-table --table-name probe-c | jq '.TableDescription.TableStatus'
ddb describe-table --table-name probe-c | head -3
sleep 2
ddb describe-table --table-name probe-c | head -3
ddb list-tables | jq -c .TableNames

step "Error output shape for the console: a ValidationException as JSON"
aws dynamodb get-item --table-name nope --key '{"id":{"S":"1"}}' --cli-error-format json 2>&1 | head -5
```

The follow-up on a GSI added after items, and TTL expiry:

```sh
#!/usr/bin/env bash
# Run with: .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe-dynamodb-3.sh
set -uo pipefail
t=probe-three
aws dynamodb create-table --table-name $t --attribute-definitions AttributeName=pk,AttributeType=S \
  --key-schema AttributeName=pk,KeyType=HASH --billing-mode PAY_PER_REQUEST >/dev/null
for i in 1 2 3; do aws dynamodb put-item --table-name $t --item "{\"pk\":{\"S\":\"$i\"},\"n\":{\"N\":\"$i\"},\"ttl\":{\"N\":\"1\"}}"; done
aws dynamodb put-item --table-name $t --item '{"pk":{"S":"keep"},"n":{"N":"9"},"ttl":{"N":"4102444800"}}'
aws dynamodb update-table --table-name $t --attribute-definitions AttributeName=n,AttributeType=N \
  --global-secondary-index-updates '[{"Create":{"IndexName":"byN","KeySchema":[{"AttributeName":"n","KeyType":"HASH"}],"Projection":{"ProjectionType":"ALL"}}}]' >/dev/null
for s in $(seq 1 15); do
  printf '%ss: ' "$s"; aws dynamodb describe-table --table-name $t --output json | jq -c '{t: .Table.TableStatus, g: [.Table.GlobalSecondaryIndexes[]? | .IndexStatus]}'
  sleep 1
done
aws dynamodb query --table-name $t --index-name byN --key-condition-expression 'n = :n' --expression-attribute-values '{":n":{"N":"2"}}' --output json 2>&1 | head -4
aws dynamodb update-time-to-live --table-name $t --time-to-live-specification Enabled=true,AttributeName=ttl 2>&1 | head -2
for s in 5 30 60; do sleep $s; printf 'ttl +%ss: ' $s; aws dynamodb scan --table-name $t --select COUNT --output json | jq -c .Count; done
aws dynamodb describe-time-to-live --table-name $t --output json | jq -c .
```

## Plan

### Operations

- **Core:** ListTables, DescribeTable (both pages), CreateTable and DeleteTable (Tables, the
  table's page), Scan and Query (Items), GetItem (the item editor reads the whole item, never an
  index's partial copy), PutItem (create, edit, duplicate), DeleteItem (the editor).
- **Common:** Scan with `Select: COUNT` (Count items), Scan of keys plus BatchWriteItem (Delete
  all items; Delete expired items now), DescribeTimeToLive and UpdateTimeToLive,
  DescribeContinuousBackups and UpdateContinuousBackups, UpdateTable (stream, deletion
  protection) (Settings), ListTagsOfResource, TagResource, UntagResource (Tags),
  ExecuteStatement (PartiQL editor).
- **Left out:** UpdateItem's expressions (the editor writes whole items); creating and deleting
  indexes, billing and capacity changes (generic console: rare, and a stack sets them);
  backups, restores and exports (rare, and restores come back empty on this release);
  transactions and batch gets (code does them); global tables, contributor insights, Kinesis
  destinations, resource policies, bulk operations, vector search (production-only). The
  stream's records need DynamoDB Streams' client package: next iteration, asked first.

### Workflows

- See what a table holds: open the table (Items scans 50 at a time, Load more) (Scan).
- Find items by key: Query, the partition key's value, a sort key condition, Descending (Query).
- Find items by an attribute: Add filter, attribute, condition, type, value; placeholders keep
  reserved words working (Scan or Query with FilterExpression).
- Read an index: Indexes tab, an index's name, which opens Items on it (`?index=`).
- Seed an item: Create item, plain JSON (or DynamoDB JSON for sets and binary), Save; refuses
  to overwrite an item with the key (PutItem with `attribute_not_exists`).
- Change an item: open it (GetItem), edit, Save (PutItem); a changed key saves a new item and
  keeps the old one; Duplicate; Delete, confirmed (DeleteItem).
- Reset: Delete all items, confirmed (Scan keys, BatchWriteItem deletes, unprocessed retried).
- Count: Count items (Scan COUNT, all pages), since DescribeTable's count stays 0 here.
- TTL: Settings, Turn on with the attribute; expired items are marked in Items; Delete expired
  items now, confirmed. Polls while `ENABLING`.
- Check what a stack set: the header (key, capacity mode, indexes, stream, ARN), Indexes,
  Settings.
- PartiQL: pick a table to prefill a SELECT, write, Run (or Ctrl+Enter); results in the same
  grid, Load more by `NextToken`. A statement runs once per Run, never on a refetch.
- Creating and deleting tables poll every second while the table or an index is changing.

### Layouts

A. **Tables, a table page with tabs, and a PartiQL page (recommended).** Like SQS and RDS: a
   list, a detail page with tabs in the URL, dialogs. Items is the default tab, as Explore
   items is AWS's busiest page.

   ```
   DynamoDB > Tables > orders
   orders [ACTIVE]                       [Count items] [Delete all items] [Delete table]
   Key pk (S), sk (S) · On demand · 1 indexes · stream on
   arn:aws:dynamodb:…:table/orders  ⧉
   [Items] [Indexes] [Settings] [Tags]
   ┌ Read by [Query▾] Table or index [Table orders▾] pk (S) [CUST#1] sk (S) [Begins with▾] [ORDER#]
   │ Where [status] [Equal to▾] [String▾] [shipped] ✕
   └ [▶ Run] [Add filter] (•) Descending                                   [+ Create item]
   1 item returned of 2 read; filters dropped the rest. ⧉
   pk      sk       status   tags
   CUST#1  ORDER#2  shipped  {a, b}
   ```

B. **An item explorer as the console's main page** (AWS's Explore items): one page with a table
   picker on the left and the explorer on the right; tables' settings in a dialog. Faster to
   hop between tables, but the settings, indexes and tags have no page of their own, and links
   to a table (from CloudFormation's stack resources) would land on a picker.

C. **Several top-level pages** (Tables, Explore items, PartiQL, Settings across tables). Like
   IAM; more pages than this service's few settings need.

Size of A: 4 plain `.ts` files (attribute values, search, map, item editing) with tests, 10
pages and dialogs, the client and hooks. No new shadcn component and no new term.

### Decision

Layout A, Claude's call (delegated, 2026-12-19). No new term or rule. `@aws-sdk/client-dynamodb`
was approved by Andrew on 2026-12-19 (with the Step Functions and Kinesis packages), pinned to
3.1184.0 like the others. Reading stream records needs `@aws-sdk/client-dynamodb-streams`: not
asked yet, so not built.

## Build

Built 2026-12-19, layout A.

- `src/engine`: `@aws-sdk/client-dynamodb` 3.1184.0 as a dev dependency (types only), the
  `DynamoDB` namespace in `src/sdk.ts`. The lockfile also moved `@aws-sdk/types`,
  `@smithy/types` and `@aws-sdk/xml-builder` up a patch, resolved with `--before` two weeks ago.
- `api/dynamodb/attribute-values.ts`: DynamoDB JSON and plain JSON both ways; which items plain
  JSON holds exactly (no sets, blobs, or numbers a JavaScript number rounds); parsing either with
  DynamoDB JSON's types checked; cell text; columns; keys; expiry.
- `api/dynamodb/search.ts`: the explorer's form as Query or Scan expressions, every name and
  value through a placeholder. `map.ts`: DescribeTable as the console's table, TTL, tags.
  `client.ts`, `queries.ts`: the calls and hooks.
- `features/dynamodb/`: `tables-page.tsx`, `create-table-dialog.tsx`, `table-page.tsx` (Count
  items, Delete all items, Delete table), `table-tabs.ts`, `items-tab.tsx`, `item-grid.tsx`,
  `item-dialog.tsx` and `item-editing.ts`, `indexes-tab.tsx`, `settings-tab.tsx`,
  `tags-tab.tsx`, `partiql-page.tsx`. Routes in `router.tsx`, the entry in
  `service-views.ts` (Database, `TableIcon`).
- Tests: `test/dynamodb-attribute-values.test.ts`, `dynamodb-search.test.ts`,
  `dynamodb-map.test.ts`, `dynamodb-item-editing.test.ts`. Smoke: create a table with a sort
  key; an item in plain JSON and one with a string set in DynamoDB JSON; a query filtered on
  `status`; the set item opens as DynamoDB JSON; TTL on; Delete all items; a PartiQL INSERT
  and SELECT.

Left for the next iteration: a stream's records (DynamoDB Streams' package, asked first);
creating and deleting GSIs; generating SDK code from a search; export of all items to a file.

## Iterations

None yet.
