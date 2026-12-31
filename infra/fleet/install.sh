#!/bin/sh
# Turns a fresh Linux server into the server of one school, at any provider. The owner portal hands this file
# out with the agent, the stack and the public release key packed into it, see packages/domain/src/fleetSetup.ts.
#   curl -fsSL https://campusweave.example.com/api/fleet/install.sh | sudo sh -s -- --site https://school.example.com --code ABCD...
# Running it again brings the agent up to date and keeps the school, its keys and its records.
# Lines that begin with == are steps and one with !! says why it stopped. The portal shows only those.
set -eu
main() {
  PORTAL='@PORTAL@'
  SITE='@SITE@'
  CODE='@CODE@'
  FLAGS='@FLAGS@'
  NODE_VERSION=24.24.0
  NODE_SHA=dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937
  FOLDER=/opt/campusweave
  AGENT=/opt/campusweave-agent
  while [ $# -gt 0 ]; do
    case "$1" in
      --site) SITE=$2; shift 2 ;;
      --code) CODE=$2; shift 2 ;;
      # The sign-in for demos, and a certificate that this server makes itself. See docs/fleet.md.
      --practice | --private-certificate) FLAGS="$FLAGS $1"; shift ;;
      *) stop "Unknown option $1." ;;
    esac
  done

  step 'Checking the server'
  [ "$(id -u)" = 0 ] || stop 'Run this as root, for example with sudo.'
  [ "$(uname -s)" = Linux ] || stop 'This is not a Linux server.'
  [ "$(uname -m)" = x86_64 ] || stop 'The server needs an Intel or AMD processor (x86-64).'
  [ -d /run/systemd/system ] || stop 'The server needs systemd. Use for example Ubuntu 24.04.'
  if [ -z "$SITE" ] && [ -f "$FOLDER/site.env" ]; then SITE=$(sed -n 's/^SITE=//p' "$FOLDER/site.env"); fi
  [ -n "$SITE" ] || stop 'Give the address of the school with --site https://school.example.com.'
  [ -n "$CODE" ] || [ -f "$FOLDER/identity.json" ] || stop 'Give the code from the portal with --code.'
  memory=$(awk '/^MemTotal/ { print int($2 / 1024) }' /proc/meminfo)
  [ "$memory" -ge 3400 ] || stop "The server has $memory MB of memory. It needs at least 4 GB, and 8 GB for about 1,000 students."
  mkdir -p "$FOLDER"
  # What the programs say goes here, whoever runs this. Lines for people go to the screen.
  (umask 077; : > "$FOLDER/install.log")
  exec 2>> "$FOLDER/install.log"
  disk=$(df -Pm "$FOLDER" | awk 'NR == 2 { print int($4 / 1024) }')
  if [ ! -f "$FOLDER/state.json" ]; then
    [ "$disk" -ge 15 ] || stop "Only $disk GB of disk is free. A new server needs at least 15 GB."
    for port in 80 443; do
      # Our own entry point is there when an earlier try got this far.
      if [ ! -f "$FOLDER/compose.yml" ] && ss -ltnH "sport = :$port" 2>/dev/null | grep -q .; then
        stop "Another program uses port $port. Use a server that does nothing else."
      fi
    done
  fi
  host=${SITE#*://}
  host=${host%%[:/]*}
  getent hosts "$host" >/dev/null || step "Warning: $host does not exist in DNS yet. Point it to this server"

  if ! docker compose version >/dev/null 2>&1; then
    step 'Installing Docker'
    export DEBIAN_FRONTEND=noninteractive
    . /etc/os-release
    if [ "${ID:-}" = ubuntu ]; then
      # A new machine is often busy with its own first updates.
      apt-get -o DPkg::Lock::Timeout=600 -q update >&2 || stop 'The package list could not be fetched.'
      apt-get -o DPkg::Lock::Timeout=600 -q -y install docker.io docker-compose-v2 ca-certificates curl >&2 || stop 'Docker could not be installed.'
    else
      fetch https://get.docker.com "$FOLDER/docker.sh" || stop 'The installer of Docker could not be fetched.'
      sh "$FOLDER/docker.sh" >&2 || stop 'Docker could not be installed on this kind of Linux.'
      rm -f "$FOLDER/docker.sh"
    fi
  fi
  systemctl enable --now docker >&2 2>&1 || stop 'Docker does not start.'
  docker info >/dev/null 2>&1 || stop 'Docker does not start.'

  step 'Installing the agent'
  mkdir -p "$AGENT"
  if [ "$("$AGENT/node" --version 2>/dev/null)" != "v$NODE_VERSION" ]; then
    name=node-v$NODE_VERSION-linux-x64
    fetch "https://nodejs.org/dist/v$NODE_VERSION/$name.tar.gz" "$AGENT/node.tar.gz" || stop 'Node.js could not be fetched from nodejs.org.'
    echo "$NODE_SHA  $AGENT/node.tar.gz" | sha256sum -c - >/dev/null 2>&1 || stop 'Node.js arrived damaged.'
    tar -xzf "$AGENT/node.tar.gz" -C "$AGENT" --strip-components=2 "$name/bin/node"
    rm -f "$AGENT/node.tar.gz"
  fi
  unpack
  cp "$AGENT/release.pub" "$FOLDER/release.pub"

  # Only a firewall on the server itself. One at the provider has to be opened there.
  if command -v ufw >/dev/null && ufw status | grep -q '^Status: active'; then
    ufw allow 80/tcp >&2; ufw allow 443/tcp >&2
  elif command -v firewall-cmd >/dev/null && firewall-cmd --state >/dev/null 2>&1; then
    firewall-cmd -q --permanent --add-service=http --add-service=https; firewall-cmd -q --reload
  fi

  step 'Starting the database, the sign-in and the entry point'
  # shellcheck disable=SC2086
  "$AGENT/node" "$AGENT/agent/agent.mjs" setup --folder "$FOLDER" --site "$SITE" $FLAGS >&2 || stop "The database or the sign-in did not start. The reason is in $FOLDER/install.log on the server."
  if [ -n "$CODE" ]; then
    step 'Joining the portal'
    CAMPUS_CODE=$CODE "$AGENT/node" "$AGENT/agent/agent.mjs" join --folder "$FOLDER" --portal "$PORTAL" >&2 || stop "The portal at $PORTAL did not accept this server. The code works once, for an hour."
  fi
  cp "$AGENT/stack/campusweave-agent.service" /etc/systemd/system/campusweave-agent.service
  systemctl daemon-reload
  systemctl enable campusweave-agent >&2
  systemctl restart campusweave-agent || stop 'The agent does not start.'
  step 'The server is ready. It now installs the release'
}
step() { echo "== $1"; }
stop() { echo "!! $1"; exit 1; }
fetch() {
  if command -v curl >/dev/null; then curl -fsSL --retry 3 -o "$2" "$1" >&2; else wget -q -O "$2" "$1" >&2; fi
}
unpack() {
  rm -rf "$AGENT/agent" "$AGENT/stack"
@FILES@
}
# The last line starts everything, so a download that was cut short does nothing.
main "$@"
