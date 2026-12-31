#!/bin/sh
set -eu
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -f "$work/health"; rmdir "$work"' EXIT
cc -static -o "$work/health" health.c
chmod 755 "$work/health"
tar -C "$work" -cf - health | docker import --change 'ENTRYPOINT ["/health"]' --change 'USER 65534' -
