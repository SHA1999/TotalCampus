#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
state=$(mktemp -d)
image=$(sh engine/sample/image.sh)
run() { python3 -m engine.compose --state "$state" "$@"; }
python3 -m engine.compose --state "$state" serve maple 0 &
pid=$!
cleanup() {
    kill "$pid" || true
    wait "$pid" || true
    run stop maple
    docker image rm "$image"
    python3 -c 'import shutil,sys; shutil.rmtree(sys.argv[1])' "$state"
}
trap cleanup EXIT
sleep 1
port=$(cat "$state/compose/maple/port")
check() { curl --fail --silent "http://127.0.0.1:$port/health" | grep -F "$1"; }
run deploy maple 1.0.0 "$image"
check 1.0.0
run deploy maple 1.1.0 "$image"
check 1.1.0
run rollback maple
check 1.0.0
