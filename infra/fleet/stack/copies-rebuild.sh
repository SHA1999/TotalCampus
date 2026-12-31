#!/bin/sh
# Builds a whole database from the copies in a volume of its own and reads all of it. Nothing connects to it and
# nothing leaves it. NAME is the full copy to begin with and TIME the moment to stop at, or empty for the newest.
# The last line says what was found.
set -eu
data=/var/lib/postgresql/data
find "$data" -mindepth 1 -delete
chmod 700 "$data"
/bin/sh /backup/copies-tool.sh backup-fetch "$data" "$NAME" >&2
touch "$data/recovery.signal"
start() {
  pg_ctl start -D "$data" -w -t 3600 -l /tmp/log -o "-c listen_addresses='' -c archive_mode=off \
    -c restore_command='/bin/sh /backup/copies-fetch.sh %f %p' -c recovery_target_action=promote $1" >&2
}
ask() { psql -U tc_owner -d postgres -Atqc "$1"; }
fail() { tail -n 40 /tmp/log >&2; exit 1; }
finished() {
  while :; do
    case "$(ask 'SELECT pg_is_in_recovery()' 2>/dev/null)" in
      f) return 0 ;;
      t) sleep 1 ;;
      *) pg_ctl status -D "$data" >/dev/null || return 1; sleep 1 ;;
    esac
  done
}
if [ -n "${TIME:-}" ]; then
  if ! { start "-c recovery_target_time='$TIME'" && finished; }; then
    # Nothing changed after that moment, so the newest state is the one asked for.
    grep -q 'recovery ended before configured recovery target was reached' /tmp/log || fail
    start '' && finished || fail
  fi
else
  start '' && finished || fail
fi
until=$(ask "SELECT to_char(pg_last_xact_replay_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"')")
schools=$(ask "SELECT count(*) FROM campus.schools WHERE id<>'platform'")
# A row that cannot be read ends this with an error.
for name in $(ask "SELECT datname FROM pg_database WHERE datallowconn AND datname NOT LIKE 'template%'"); do
  pg_dump -U tc_owner -d "$name" -Fc -Z0 > /dev/null
done
pg_ctl stop -D "$data" -m fast -w >&2
echo "{\"until\":\"$until\",\"schools\":$schools}"
