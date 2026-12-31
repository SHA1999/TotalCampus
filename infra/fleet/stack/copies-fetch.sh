#!/bin/sh
# restore_command. WAL-G says 74 when a piece does not exist, which is how PostgreSQL knows that it has reached
# the end. Any other trouble has to stop the recovery, or changes would be missing without a word.
/bin/sh /backup/copies-tool.sh wal-fetch "$1" "$2"
code=$?
[ $code -eq 0 ] && exit 0
[ $code -eq 74 ] && exit 1
exit 200
