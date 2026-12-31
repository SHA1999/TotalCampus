# School servers and updates

**Deployments** in the [owner portal](platform.md) shows every server that runs CampusWeave, which release it has and whether it is well. New releases are installed and taken back from there. The reasons for this design are in [decision 1](decisions/0001-school-deployments.md).

Nothing here has touched the live site. It was built and tried on made-up servers only. See [what is not done yet](#not-done-yet).

## How it works

```
Build computer            Owner portal                    Each server
signs a release  ──────▶  keeps the list, approvals  ◀──  agent asks for work every 20 to 30 seconds,
with release.key          and history                     checks the signature with its own release.pub,
                                                          installs, reports back
```

- A **server** holds one large school or several small ones. It has its own database, web apps, API and background worker. If the portal is away, the school notices nothing.
- An **agent** on each server calls the portal. The portal never connects to a server and cannot send it a command. All it can do is name a release that you signed.
- A **release** is one image with everything in it, named by its digest, with a signed note: version, commit, the database change it needs and the oldest database change that it, and the releases that worked with it, still accept.

## An update, step by step

On a server the app has two places, blue and green. One is open and the other is free.

1. Fetch the image. Stop if less than 5 GB of disk is free.
2. If the release changes the database, save a copy of it and make the change. The open release goes on working.
3. Start the new release in the free place and check every app, the API and the database.
4. Send everyone to it and check the site from outside. Restart the background worker with the new release.
5. Keep the old release for 15 minutes for pages that people still have open, then stop it.

If step 1, 2 or 3 fails, people stay on the old release. If step 4 fails, the agent goes back by itself.

Several servers are updated in groups: test servers first, then 2, 8, 20 and the rest. The next group starts only when each server of the last one has been well for the time you choose, 15 minutes at first. One failure, one server that is not well or one that stops reporting pauses the whole update.

A **rollback** sends one server back to its previous release at once. The database stays as it is, so nothing that was entered is lost. It is possible only if the previous release accepts the newer database.

## Who may do what

| Role    | May                                                                                         |
| ------- | ------------------------------------------------------------------------------------------- |
| Owner   | Add servers, releases and codes. Approve an update of live servers. Everything below        |
| Manager | Start an update of test servers, ask for one of live servers, pause, continue and roll back |
| Viewer  | Look                                                                                        |

An owner cannot approve their own request, unless they are the only owner. Every action is in **Activity**.

## Try it without any server

```
pnpm dev:local
pnpm fleet practice --servers 4
```

The second command signs three small releases and joins four pretend servers, one for tests. Open **CampusWeave (owner portal)**, then **Deployments**. Release 1.2.0 is made to fail, so that you can see an update pause.

`pnpm test:fleet` does it for real in Docker: it installs the app on an empty server, updates it with a database change while requests keep coming, refuses a broken release and rolls back.

## Setting it up

### Once: the release key

```
pnpm fleet keys
```

This writes `release.key` and `release.pub` to `.local/releases`. Keep a copy of `release.key` in a safe place, away from every server and from Git. Whoever has it can put software on every school's server. Copy `release.pub` into `TC_HOME` of the owner portal.

### For each release

Commit your work, then:

```
pnpm fleet image --version 1.4.0 --push ghcr.io/you/campusweave
pnpm fleet release --version 1.4.0 --image ghcr.io/you/campusweave@sha256:... --oldest 108 --notes "Term fees"
```

Use a private registry, because the image holds the whole app. `--oldest` is a promise: releases that know the database up to migration 108 still work after this release has changed it. The command names migrations that remove or rename something, so that you can look at them first. Without `--oldest` there is no way back across a database change.

Add the file that the second command writes under **Deployments → Releases**.

### For each server

It needs Linux, Docker with Compose, Node 24, at least 2 processors and 8 GB of memory, and its address in DNS. In the [load tests](load-tests.md) that size carried one school of 1,000 students. Ports 80 and 443 are open to people. The agent needs no open port.

1. Copy `infra/fleet/agent` and `infra/fleet/stack` to `/opt/campusweave-agent`. If the registry is private, run `docker login` on the server with a key that can only read.
2. Prepare the server, then put `release.pub` in `/opt/campusweave`:
   ```
   node agent/agent.mjs setup --site https://school.example.com
   ```
3. Read `/opt/campusweave/app.env`. A real school needs [Keycloak](keycloak.md) and [object storage](object-storage.md) there, and the app does not start without them. A practice server can use `TC_AUTH=local`.
4. Choose **Add server** in the portal and run the command that it shows, from `/opt/campusweave-agent`. The code works once, for an hour.
5. Start the agent: copy `stack/campusweave-agent.service` to `/etc/systemd/system`, then `systemctl enable --now campusweave-agent`.
6. Install the first release with **Update servers**, then add the school:
   ```
   cd /opt/campusweave
   docker compose --env-file site.env --env-file images.env run --rm tools node tools/school.mjs add --id green --name "Green Valley School" --admin "Meera Iyer"
   ```

## When something goes wrong

| What you see           | What to do                                                                                                                                                                                                           |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An update is paused    | Open the server's line to see its last step. `/opt/campusweave/last-failure.log` on the server has what the release said. **Try again** repeats it on the failed servers. **Leave them out** goes on with the others |
| Not well               | The line names the part that does not answer. After an update, **Roll back**. Otherwise look at `docker compose logs` on the server                                                                                  |
| Not reporting          | The agent or the machine is away. The school may still work. Open its address, then look at `journalctl -u campusweave-agent`                                                                                        |
| No **Roll back**       | There is no earlier release, or it cannot work on the newer database. Make a new release with the correction                                                                                                         |
| The server was rebuilt | **Edit → Make a new code**, then join again. The old key stops working                                                                                                                                               |
| A bad release          | **Releases → Withdraw**. Nobody can install it any more                                                                                                                                                              |

An agent that stops in the middle of an update carries on from where it was. It never leaves people without a release.

## Copies of the database

The agent saves one every day and one before each database change, in `/opt/campusweave/backups`, and keeps the last seven. **They are on the same machine**, so they help after a mistake and not after a lost disk. Before a real school depends on a server, copy `backups` and `home` (it holds the keys that unlock bank and tax numbers) to another place every day, and practise putting them back:

```
docker compose --env-file site.env --env-file images.env exec -T database pg_restore -U tc_owner -d <an empty database> < backups/<file>.dump
```

## Rules for database changes

An update runs the old and the new app on one database for a while, so a migration may only add. To rename or remove something, add the new form in one release, move the data, and remove the old form in a later one, whose `--oldest` then rises. A migration waits at most 15 seconds for a lock and then gives up, so that a busy school is not held up.

## In the code

| Part                                                     | Where                                                                                              |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Pages                                                    | `apps/platform/src/features/deployments`                                                           |
| Rules, groups and approval                               | `packages/domain/src/fleet.ts`, `packages/contracts/src/fleet.ts` and migration `110_fleet.sql`    |
| API for the team (`platform/fleet`) and agents (`fleet`) | `apps/api/src/fleet.controller.ts`                                                                 |
| Agent                                                    | `infra/fleet/agent`: `update.mjs` holds the order of the steps and `docker.mjs` the work in Docker |
| Image and server                                         | `infra/fleet/image`, `infra/fleet/stack`                                                           |
| Commands                                                 | `tools/fleet.mjs`                                                                                  |
| Tests                                                    | `tests/fleet-checks.mjs`, `tests/fleet/server.e2e.mjs`, use case OWN-05                            |

Each request of an agent is signed with a key that is made on its server and never leaves it. The portal keeps the public half, refuses a request that is older than the last one, and gives an agent only the work of its own server. The agent sends versions, health and free space, and nothing about a school's people.

## Not done yet

- Copies away from the machine, copies of files, and a tested restore of a whole server.
- Two-step sign-in or a fresh sign-in before an approval. Until then, turn on two-step sign-in for every owner.
- A message to you when an update pauses or a server goes silent. The page shows it.
- Totals of schools on other servers. The overview counts the schools in the portal's own database. Adding a school there does not create it on another server.
- Moving a school that exists from a shared server to its own.
- The current live site is not run this way. Moving it needs a planned evening, a full copy and a rehearsal.
- Keycloak and object storage in the Docker rehearsal, which uses the app's own sign-in.
- A second machine. One server is still away while its machine is.
