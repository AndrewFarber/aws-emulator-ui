#!/usr/bin/env bash
# Deploy, verify and destroy the sample stack against a native AWS Emulator,
# with Docker made unreachable.
#
#   MODE=strip     (default) remove custom resources from cdk.out, then deploy
#   MODE=emulator  keep them, for AWS Emulator's CloudFormation to run (fails
#                  today: a custom resource times out, or is skipped silently
#                  and the checks catch it; re-run to see when it catches up)
#
# Run from the repo root:  nix develop -c test/e2e/run.sh
set -euo pipefail

MODE="${MODE:-strip}"
PORT="${PORT:-9297}"
TIMEOUT="${TIMEOUT:-300}"
case "$MODE" in
  strip | emulator) ;;
  *)
    echo "MODE must be strip or emulator, not '$MODE'" >&2
    exit 2
    ;;
esac
[[ "$PORT" =~ ^[0-9]+$ ]] || {
  echo "PORT must be a number, not '$PORT'" >&2
  exit 2
}
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
APP="$ROOT/examples/python-cdk"
RUN="$HOME/.aws/emulator/$PORT"
WORK="$ROOT/.slipwork/test-$MODE"
rm -rf "$WORK" && mkdir -p "$WORK"

# Test the slipwork built from the current source.
(cd "$ROOT" && go build -o "$WORK/slipwork" ./src/cli)
SLIPWORK="$WORK/slipwork"

# Prove the path is Docker-free: any docker call fails.
export DOCKER_HOST="unix:///nonexistent/docker.sock"

pass=0
fail=0
check() { # check <name> <expected> <actual>
  if [[ "$3" == "$2" ]]; then
    echo "  PASS  $1"
    pass=$((pass + 1))
  else
    echo "  FAIL  $1: expected '$2', got '$3'"
    fail=$((fail + 1))
  fi
}

healthy() {
  [[ -f "$RUN/ca.pem" ]] &&
    curl -sf --max-time 2 --cacert "$RUN/ca.pem" "https://127.0.0.1:$PORT/__admin/health" >/dev/null
}

# Never test against an emulator we didn't start: it may hold someone's state,
# and this script deploys into it and destroys stacks.
if (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null; then
  echo "port $PORT is already in use; stop that process or set PORT=<free port>" >&2
  exit 1
fi

echo "== start aws-emulator $(aws-emulator --version | head -1) on :$PORT (mode: $MODE)"
aws-emulator -p "$PORT" -b 127.0.0.1 --auth on --telemetry off >"$WORK/emulator.log" 2>&1 &
EMU_PID=$!
trap 'kill "$EMU_PID" 2>/dev/null; wait "$EMU_PID" 2>/dev/null || true' EXIT
for _ in $(seq 1 60); do
  kill -0 "$EMU_PID" 2>/dev/null || break # our emulator exited
  healthy && break
  sleep 0.5
done
if ! kill -0 "$EMU_PID" 2>/dev/null || ! healthy; then
  echo "emulator did not come up" >&2
  cat "$WORK/emulator.log" >&2
  exit 1
fi

# AWS CLI and CDK CLI -> emulator, from the run dir's config and credentials.
# Region and endpoint variables override the config file, so clear them too.
unset AWS_PROFILE AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN \
  AWS_REGION AWS_DEFAULT_REGION AWS_CA_BUNDLE "${!AWS_ENDPOINT_URL@}"
export AWS_CONFIG_FILE="$RUN/config" AWS_SHARED_CREDENTIALS_FILE="$RUN/emulator_credentials"
# The CDK CLI's JavaScript SDK ignores ca_bundle in the config; Node takes the CA here.
export NODE_EXTRA_CA_CERTS="$RUN/ca.pem" CDK_DISABLE_CLI_TELEMETRY=true

cd "$APP"
echo "== synth"
cdk synth --quiet --output "$WORK/synth" >"$WORK/synth.log" 2>&1 || {
  cat "$WORK/synth.log"
  exit 1
}
app="$WORK/synth"
if [[ "$MODE" == strip ]]; then
  echo "== strip custom resources"
  "$SLIPWORK" cdk strip "$WORK/synth" "$WORK/cdk.out"
  app="$WORK/cdk.out"
fi

# What the release is expected to struggle with, for reading a failure below
# against. It exits 3 when anything isn't fully covered; that's not a failure.
echo "== slipwork cdk check"
check_rc=0
SLIPWORK_INSTANCE="$PORT" "$SLIPWORK" cdk check "$app" >"$WORK/check.log" 2>&1 || check_rc=$?
sed -n '/^Custom resources/,/^$/p; /^Not created/,/^$/p' "$WORK/check.log"
if [[ "$MODE" == strip ]]; then
  check "cdk check finds no custom resources after strip" "" "$(grep '^Custom resources' "$WORK/check.log" || true)"
else
  check "cdk check names the custom resources" "Custom resources (4), partial" \
    "$(grep -o '^Custom resources ([0-9]*), [a-z]*' "$WORK/check.log" || true)"
fi
[[ "$check_rc" == 0 || "$check_rc" == 3 ]] || {
  cat "$WORK/check.log"
  exit 1
}

account=$(aws sts get-caller-identity --query Account --output text)
region=$(aws configure get region)
echo "== cdk bootstrap aws://$account/$region"
bootstrap=(timeout "$TIMEOUT" cdk bootstrap "aws://$account/$region" --app "$app")
if ! "${bootstrap[@]}" >"$WORK/bootstrap.log" 2>&1; then
  tail -15 "$WORK/bootstrap.log"
  exit 1
fi

echo "== cdk deploy"
start=$SECONDS
set +e
timeout "$TIMEOUT" cdk deploy SampleStack --app "$app" --require-approval never \
  --outputs-file "$WORK/outputs.json" >"$WORK/deploy.log" 2>&1
deploy_rc=$?
set -e
echo "  ($((SECONDS - start))s, log: $WORK/deploy.log)"
check "deploy exit code" 0 "$deploy_rc"
((deploy_rc == 0)) || tail -15 "$WORK/deploy.log"

if ((deploy_rc == 0)); then
  echo "== verify"
  jq -c . "$WORK/outputs.json"
  bucket=$(jq -r '.SampleStack.BucketName' "$WORK/outputs.json")
  table=$(jq -r '.SampleStack.TableName' "$WORK/outputs.json")
  fn=$(aws lambda list-functions --query "Functions[?contains(FunctionName,'GreeterFn')].FunctionName | [0]" --output text)

  check "bucket exists" "ok" "$(aws s3api head-bucket --bucket "$bucket" >/dev/null 2>&1 && echo ok)"
  check "slipwork call sees the bucket" "$bucket" \
    "$("$SLIPWORK" call --instance "$PORT" s3 ListBuckets 2>&1 |
      jq -r --arg name "$bucket" '.Buckets[] | select(.Name == $name) | .Name' 2>&1)"
  check "table exists" "ACTIVE" \
    "$(aws dynamodb describe-table --table-name "$table" --query Table.TableStatus --output text 2>&1)"
  aws lambda invoke --function-name "$fn" --cli-binary-format raw-in-base64-out \
    --payload '{"RequestType":"Create","ResourceProperties":{"Name":"direct"}}' \
    "$WORK/invoke.json" >/dev/null 2>&1 || true
  check "plain Lambda invoke (Python, emulator runtime)" "hello, direct" \
    "$(jq -r '.Data.Greeting' "$WORK/invoke.json" 2>&1)"

  if [[ "$MODE" == strip ]]; then
    # shellcheck disable=SC2016 # backticks are a JMESPath literal, not a subshell
    check "BucketDeployment stripped (bucket empty)" "0" \
      "$(aws s3api list-objects-v2 --bucket "$bucket" --query 'length(Contents || `[]`)' --output text 2>&1)"
    check "AwsCustomResource stripped (no seed item)" "None" \
      "$(aws dynamodb get-item --table-name "$table" --key '{"pk":{"S":"seed"}}' \
        --query 'Item.msg.S' --output text 2>&1)"
    check "GreetingOutput dropped" "null" "$(jq -r '.SampleStack.GreetingOutput' "$WORK/outputs.json")"
  else
    check "BucketDeployment copied hello.txt" "hello from BucketDeployment" \
      "$(aws s3 cp "s3://$bucket/hello.txt" - 2>&1)"
    check "AwsCustomResource seeded DynamoDB" "hello from AwsCustomResource" \
      "$(aws dynamodb get-item --table-name "$table" --key '{"pk":{"S":"seed"}}' \
        --query 'Item.msg.S' --output text 2>&1)"
    check "cr.Provider (Python) returned data" "hello, emulator" \
      "$(jq -r '.SampleStack.GreetingOutput' "$WORK/outputs.json")"
  fi

  echo "== cdk destroy"
  set +e
  timeout "$TIMEOUT" cdk destroy SampleStack --app "$app" --force >"$WORK/destroy.log" 2>&1
  destroy_rc=$?
  set -e
  check "destroy exit code" 0 "$destroy_rc"
  ((destroy_rc == 0)) || tail -15 "$WORK/destroy.log"
  check "bucket deleted" "gone" \
    "$(aws s3api head-bucket --bucket "$bucket" >/dev/null 2>&1 && echo still-there || echo gone)"
fi

echo "== result: $pass passed, $fail failed"
((fail == 0))
