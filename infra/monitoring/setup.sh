#!/bin/sh
# Sets up the collector on a Debian or Ubuntu server that runs CampusWeave. Run it as root from the
# repository, again after each change to config.alloy. See docs/monitoring.md.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
settings=/etc/campusweave/monitoring.env
[ "$(id -u)" = 0 ] || { echo "Run this as root." >&2; exit 1; }
[ -f "$settings" ] || { echo "Fill in $settings first. See monitoring.env.example." >&2; exit 1; }
chmod 600 "$settings"
for name in GRAFANA_LOGS_URL GRAFANA_LOGS_USER GRAFANA_METRICS_URL GRAFANA_METRICS_USER GRAFANA_TOKEN TC_PUBLIC_URL; do
  grep -q "^$name=." "$settings" || { echo "$name is empty in $settings." >&2; exit 1; }
done

# The journal holds the logs of everything here, so it gets a limit of its own.
mkdir -p /etc/systemd/journald.conf.d
printf '[Journal]\nStorage=persistent\nSystemMaxUse=500M\nMaxRetentionSec=30day\n' \
  > /etc/systemd/journald.conf.d/campusweave.conf
systemctl restart systemd-journald

# Docker writes to the journal too, instead of files that grow without end. Only containers made after
# this use it, and Docker must restart, so that part is left to a moment when the site may be down.
if command -v docker >/dev/null; then
  if [ ! -e /etc/docker/daemon.json ]; then
    mkdir -p /etc/docker
    printf '{ "log-driver": "journald" }\n' > /etc/docker/daemon.json
    echo "Docker will write to the journal after: systemctl restart docker, and docker compose up with --force-recreate."
  elif ! grep -q '"journald"' /etc/docker/daemon.json; then
    echo "Add \"log-driver\": \"journald\" to /etc/docker/daemon.json by hand." >&2
  fi
fi

if ! command -v alloy >/dev/null; then
  mkdir -p /etc/apt/keyrings
  curl -fsSL https://apt.grafana.com/gpg-full.key -o /etc/apt/keyrings/grafana.asc
  chmod 644 /etc/apt/keyrings/grafana.asc
  echo "deb [signed-by=/etc/apt/keyrings/grafana.asc] https://apt.grafana.com stable main" \
    > /etc/apt/sources.list.d/grafana.list
  apt-get update
  apt-get install -y alloy
fi
alloy validate "$here/config.alloy"
install -m 644 "$here/config.alloy" /etc/alloy/config.alloy
install -D -m 644 "$here/alloy.service.conf" /etc/systemd/system/alloy.service.d/campusweave.conf
systemctl daemon-reload
systemctl enable alloy
systemctl restart alloy
sleep 5
systemctl is-active alloy
