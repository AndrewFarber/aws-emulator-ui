#!/usr/bin/env bash
# Deploy, verify and delete the sample stack on a fresh, managed AWS Emulator,
# through the engine (cdk-deployment.ts, beside it), with Docker made unreachable.
#
#   MODE=strip     (default) remove custom resources from cdk.out, then deploy
#   MODE=emulator  keep them, for AWS Emulator's CloudFormation to run (fails
#                  today: a custom resource times out, or is skipped silently
#                  and the checks catch it; re-run to see when it catches up)
#
# Run from the repo root:  nix develop -c src/engine/test/cdk-deployment/run.sh
set -euo pipefail

MODE="${MODE:-strip}"
PORT="${PORT:-9297}"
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
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"
APP="$HERE/python-cdk"
WORK="$ROOT/.aws-emulator-ui/test-$MODE"
rm -rf "$WORK" && mkdir -p "$WORK"

# Prove the path is Docker-free: any docker call fails.
export DOCKER_HOST="unix:///nonexistent/docker.sock"

# Never test against an emulator we didn't start: it may hold someone's state,
# and this deploys into it and deletes stacks. (The engine refuses a busy port
# too; this says so before the synth.)
if (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null; then
  echo "port $PORT is already in use; stop that process or set PORT=<free port>" >&2
  exit 1
fi

# Synthesizing runs the sample's own code; AWS Emulator UI never does (ontology rule 7),
# so the test does it with the CDK CLI. It needs no emulator: the sample pins its
# account and region.
unset AWS_PROFILE AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN \
  AWS_REGION AWS_DEFAULT_REGION AWS_CA_BUNDLE "${!AWS_ENDPOINT_URL@}"
export CDK_DISABLE_CLI_TELEMETRY=true
echo "== synth"
(cd "$APP" && cdk synth --quiet --output "$WORK/synth" >"$WORK/synth.log" 2>&1) || {
  cat "$WORK/synth.log"
  exit 1
}

node "$HERE/cdk-deployment.ts" "$MODE" "$PORT" "$WORK/synth" "$WORK"
