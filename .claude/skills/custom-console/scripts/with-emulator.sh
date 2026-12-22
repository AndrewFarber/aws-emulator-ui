#!/usr/bin/env bash
# Runs one command against a throwaway AWS Emulator, then stops it.
#
# Usage (from the repo root, in the dev shell):
#   .claude/skills/custom-console/scripts/with-emulator.sh <port> <command> [args...]
#   .claude/skills/custom-console/scripts/with-emulator.sh 9491 bash probe.sh
#
# The emulator runs under a temporary HOME, with the flags the engine passes
# (loopback, auth on, telemetry off), so it never touches ~/.aws/emulator. It
# refuses a busy port (ontology rule 1). Its state goes with it, so put every
# call of one probe in one command, usually a script.
#
# The command sees AWS_CONFIG_FILE and AWS_SHARED_CREDENTIALS_FILE set to the
# instance's own profile, so a plain `aws <service> <operation>` calls it, and
# EMULATOR_CA and EMULATOR_ENDPOINT for curl (`curl --cacert "$EMULATOR_CA"`).
set -euo pipefail

if [[ $# -lt 2 ]]; then
  echo "usage: $0 <port> <command> [args...]" >&2
  exit 2
fi
port="$1"
shift

if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then
  echo "port $port is busy; pick a free one (never 9297)" >&2
  exit 1
fi

home="$(mktemp -d)"
run="$home/.aws/emulator/$port"
log="$home/emulator.log"
pid=""

stop() {
  if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
    kill -INT "$pid"
    wait "$pid" 2>/dev/null || true
  fi
  rm -rf "$home"
}
trap stop EXIT

HOME="$home" EMULATOR_TELEMETRY=off \
  aws-emulator -p "$port" -b 127.0.0.1 --auth on --telemetry off >"$log" 2>&1 &
pid=$!

endpoint="https://127.0.0.1:$port"
ready=""
for _ in $(seq 1 120); do
  if [[ -f "$run/ca.pem" ]] && curl -sf --cacert "$run/ca.pem" -o /dev/null "$endpoint/__admin/health"; then
    ready=yes
    break
  fi
  if ! kill -0 "$pid" 2>/dev/null; then
    break
  fi
  sleep 0.5
done
if [[ -z "$ready" ]]; then
  echo "the emulator didn't answer on $endpoint; its log:" >&2
  cat "$log" >&2
  exit 1
fi

# Only the instance's own profile: no setting from the caller's shell leaks in.
env -u AWS_PROFILE -u AWS_DEFAULT_PROFILE -u AWS_ACCESS_KEY_ID -u AWS_SECRET_ACCESS_KEY \
  -u AWS_SESSION_TOKEN -u AWS_ENDPOINT_URL -u AWS_REGION -u AWS_DEFAULT_REGION -u AWS_CA_BUNDLE \
  AWS_CONFIG_FILE="$run/config" \
  AWS_SHARED_CREDENTIALS_FILE="$run/emulator_credentials" \
  AWS_PAGER="" \
  EMULATOR_CA="$run/ca.pem" \
  EMULATOR_ENDPOINT="$endpoint" \
  "$@"
