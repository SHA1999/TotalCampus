#!/bin/sh
# WAL-G with the settings of this server. Runs inside the database container, as the user postgres.
set -a
. "/backup/${SETTINGS:-backup.env}"
SSL_CERT_FILE=/backup/ca.crt
set +a
exec /backup/wal-g "$@"
