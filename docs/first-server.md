# The company's own server

The [owner portal](platform.md) sets up every school's server, so it needs a server of its own first. This page starts it on an empty machine at any provider. It was tried on a Google Cloud VM on 1 January 2027 with release 0.2.2, and took under three minutes. Setting up a school from it is in [school servers](fleet.md).

What it needs: Ubuntu 24.04 on an Intel or AMD processor, 2 processors and 8 GB of memory (the portal used 1.3 GB), 40 GB of disk, ports 80 and 443 open to everyone and port 22 only to you, and an address that points to it. For a test, `portal.203-0-113-10.sslip.io` leads to 203.0.113.10 without a domain.

1. Install Docker:
   ```
   sudo apt-get update
   sudo apt-get install -y docker.io docker-compose-v2
   sudo systemctl enable --now docker
   ```
2. Take the setup files and Node out of the company image. Nothing is built on the server:
   ```
   image=ghcr.io/you/campusweave:1.4.0-company
   sudo docker create --name unpack $image
   sudo mkdir -p /opt/campusweave-agent && cd /opt/campusweave-agent
   sudo docker cp unpack:/app/infra/fleet/agent agent
   sudo docker cp unpack:/app/infra/fleet/stack stack
   sudo docker cp unpack:/app/infra/keycloak/themes stack/themes
   sudo docker cp unpack:/usr/local/bin/node node
   sudo docker rm unpack
   ```
   Release 0.2.2 and older have no `agent/company.mjs`. Copy it there from `infra/fleet/agent`.
3. Start everything:
   ```
   sudo ./node agent/company.mjs --site https://portal.example.com --image $image --name "Your company" --owner "Your name"
   ```
   A line with `!!` says why it stopped. The same command goes on from there.
4. Sign in at `/platform` as `staff-platform@platform`. The first password is in `/opt/campusweave/home/keycloak-accounts.json` and has to be changed at once.

## Not done yet

- Updates of this server. It has not joined a portal, so its agent does not run, and a newer image has to be started with a command.
- Daily copies of its database, which the agent makes on a school's server.
- Before it can set up schools, it needs `release.pub`, see [the release key](fleet.md#once-the-release-key).
