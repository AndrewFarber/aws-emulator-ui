#!/bin/sh
# Runs aws-emulator and stops it when stdin closes (ontology rule 17). The
# engine holds the pipe to `docker run -i`'s stdin; Docker closes the
# container's stdin when that client ends, however it ended. The emulator
# ignores its own stdin, so this stops it, as the watchdog does for a process.
# `docker stop` (SIGTERM) stops it too.
set -eu

# A background job's stdin is /dev/null, so keep the real one on fd 3.
exec 3<&0

aws-emulator "$@" &
pid=$!

trap 'kill -TERM "$pid" 2>/dev/null || true' TERM INT

(
  cat <&3 >/dev/null
  echo "entrypoint: stdin closed, stopping the emulator" >&2
  kill -TERM "$pid" 2>/dev/null || true
) &

status=0
wait "$pid" || status=$?
# A trapped signal ends the wait early: wait again until the emulator exits.
while kill -0 "$pid" 2>/dev/null; do
  wait "$pid" || status=$?
done
exit "$status"
