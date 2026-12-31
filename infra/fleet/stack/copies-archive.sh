#!/bin/sh
# archive_command: PostgreSQL hands over each finished piece of its journal and keeps it until this says 0.
# Without a store there is nothing to do.
[ -f /backup/backup.env ] || exit 0
/bin/sh /backup/copies-tool.sh wal-push "$1" && exit 0
# The store is away, so the pieces pile up on this disk. The school must never stop for lack of room. Past the
# limit a piece is dropped and noted. The agent then makes a new full copy as soon as the store is back.
used=$(du -sm "$(dirname "$1")" | cut -f1)
free=$(df -Pm "$(dirname "$1")" | awk 'NR == 2 { print $4 }')
[ "$used" -lt "${WAL_LIMIT_MB:-4096}" ] && [ "$free" -gt 3072 ] && exit 1
touch /backup/state/gap && exit 0
