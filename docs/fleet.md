# School servers and updates

**Deployments** in the [owner portal](platform.md) shows every server that runs CampusWeave, which release it has and whether it is well. A new school gets its own server from one form, at any provider, and new releases are installed and taken back from there. The reasons for this design are in [decision 1](decisions/0001-school-deployments.md).

The portal itself is started as in [the company's own server](first-server.md).

Nothing here has touched the live site. It was built and tried on made-up servers only. See [what is not done yet](#not-done-yet).

## How it works

```
Build computer            Owner portal                    Each server
signs a release  ──────▶  keeps the list, approvals  ◀──  agent asks for work every 20 to 30 seconds,
with release.key          and history                     checks the signature with its own release.pub,
                                                          installs, reports back
```

- A **server** holds one school. It has everything on it: database, web apps, API, background worker, sign-in (Keycloak) and certificates. Uploaded files are on its own disk or in a store that you choose. Its database is [copied away from it](backups.md) to another one. It uses no service of the provider that it runs at, so a rented machine, DigitalOcean, Google Cloud or a computer in the school all work the same. If the portal is away, the school notices nothing.
- An **agent** on each server calls the portal. The portal connects to a server once, to install that agent, and forgets how. After that it cannot send the server a command. All it can do is name a release that you signed.
- A **release** is two images joined from the same [parts](releases.md), so that only what changed is built and fetched. The school image has every app of a school. The company image has the owner portal too. Both are named by their digests in one signed note, with the version, commit, the database change it needs and the oldest database change that it, and the releases that worked with it, still accept.

## An update, step by step

On a server the app has two places, blue and green. One is open and the other is free.

1. Fetch the image. Stop if less than 5 GB of disk is free.
2. If the release changes the database, save a copy of it and make the change. The open release goes on working.
3. Start the new release in the free place and check every app, the API and the database.
4. Send everyone to it and check the site from outside. Restart the background worker with the new release.
5. Keep the old release for 15 minutes for pages that people still have open, then stop it.

If step 1, 2 or 3 fails, people stay on the old release. If step 4 fails, the agent goes back by itself.

Several servers are updated in groups: test servers first, then 2, 8, 20 and the rest. The next group starts only when each server of the last one has been well for the time you choose, 15 minutes at first. One failure, one server that is not well or one that stops reporting pauses the whole update.

A **rollback** sends one server back to one of its last five releases at once. You choose which. The database stays as it is, so nothing that was entered is lost. It is possible only if that release accepts the newer database.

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

`pnpm test:fleet` does it for real in Docker. An empty Ubuntu machine becomes the server of a school with the ERP and the family portal, through the same form, and its administrator signs in. A second test installs the app on an empty server, updates it with a database change while requests keep coming, refuses a broken release and rolls back.

## Setting it up

### Once: the release key

```
pnpm fleet keys
```

This writes `release.key` and `release.pub` to `.local/releases`. Keep a copy of `release.key` in a safe place, away from every server and from Git. Whoever has it can put software on every school's server. Copy `release.pub` into `TC_HOME` of the owner portal.

### Once: the registry

The images are in the GitHub registry, `ghcr.io/<owner>/campusweave`. Look at **Packages → campusweave → Package settings** after the first build and make it private, unless everybody may have the app. For a private one, make a GitHub token that may only do `read:packages`, and put it in `registry.json` in `TC_HOME` of the owner portal:

```json
{ "host": "ghcr.io", "user": "your-github-name", "token": "ghp_..." }
```

The portal sends it along with each piece of work. A server uses it to fetch the image and does not keep it. Another registry works the same way.

### Once: Cloudflare R2, only if you want buckets made for you

You choose for each server where its files and backups go, with the keys of that store. Nothing has to be set up here first. If the portal should make a Cloudflare R2 bucket for the files by itself, put `cloudflare.json` in its `TC_HOME`, as in [object storage](object-storage.md#once-the-account). The form then offers that too.

### For each release

1. On GitHub choose **Actions → Release image → Run workflow** and type a version such as 1.4.0. It joins the parts of the newest code to the two images, builds the ones that are missing, and shows the next command.
2. Run that command on the computer that has `release.key`:
   ```
   git fetch origin
   pnpm fleet release --version 1.4.0 --image ghcr.io/you/campusweave@sha256:... --company ghcr.io/you/campusweave@sha256:... --commit a1b2c3d --oldest 108 --notes "Term fees"
   ```
3. Add the file that it writes under **Deployments → Releases**.

GitHub never has the key, so nobody can release anything from there alone. `--oldest` is a promise: releases that know the database up to migration 108 still work after this release has changed it. The command names migrations that remove or rename something, so that you can look at them first. Without `--oldest` there is no way back across a database change.

`pnpm fleet image --version 1.4.0 --push ghcr.io/you/campusweave` builds the images on your own computer instead.

## A server for a new school

What it needs: an empty machine with an Intel or AMD processor, Ubuntu 24.04 (another Linux with systemd may work), 4 GB of memory or more, 15 GB of free disk and ports 80 and 443 open. Take 2 processors and 8 GB for about 1,000 students, as in the [load tests](load-tests.md). Point the school's address to the machine first, because its certificate is made on the first visit.

1. Add the school under **Schools**, with its code.
2. Choose **Deployments → Set up a server**. Enter the school, its first administrator, the address, the apps and how to reach the machine: its IP address, user, and password or private key.
3. Choose where the **uploaded files** go: the server's own disk, or a private bucket at Amazon, DigitalOcean, Oracle, Cloudflare or another S3 store. Choose where the **database backups** go in the same way. The form says whether the data stays in India. See [backups](backups.md).
4. Watch the steps. In the rehearsal it took a minute and a half. A slower line takes longer.
5. Choose **Show first password** and give it to the administrator. It can be seen for ten minutes after the first look, and has to be changed at the first sign-in.

From then on the school's code leads the phone app to the new server.

The portal uses the password or key for this one connection. It is not saved, not logged and not in **Activity**. It remembers the machine's own key, so another machine cannot take its place between two tries. If the portal cannot reach the machine, choose **I run a command on the server**. The command works once, for an hour, and does the same.

If a setup stops, the page says why and **Try again** goes on from there. What the programs said is in `/opt/campusweave/install.log` on the server.

A machine that the internet cannot reach gets no public certificate. Tick **The internet cannot reach this server**. It makes its own, and each computer and phone of the school then has to trust `/opt/campusweave/home/ca.pem`. The machine itself still has to reach the portal, the registry and, for the first setup, the internet.

### Which apps a school has

The ERP holds the students, classes and fees that the rest builds on, so it is always there. CRM, HR, LMS and the family portal are chosen for each school, and can be changed later under **Servers → Edit**. The agent then starts the same release again with the new list, beside the open one, so nobody is interrupted. Nothing is deleted: an app that comes back finds its records.

Every school gets the same image. The server's `TC_APPS`, such as `ERP,Portal`, decides which apps start and which pages exist. Without the CRM, the pages that the office needs anyway (Admissions, Applications, Support, and Messages and connections) are in the ERP under **Office**.

The owner portal is not in that image. A server takes the company image only if `Platform` is one of its apps, or if it has no list of apps.

### Settings of one server

`/opt/campusweave/app.env` is yours: storage, monitoring and other options. The agent never changes it, and it wins over the rest. Where files are kept is in `files.env`: the store that was chosen in the form, or the server's own disk. To move a server that has files, see [object storage](object-storage.md#moving-a-server-that-has-files), and put the new settings in `app.env`.

## When something goes wrong

| What you see           | What to do                                                                                                                                                                                                           |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An update is paused    | Open the server's line to see its last step. `/opt/campusweave/last-failure.log` on the server has what the release said. **Try again** repeats it on the failed servers. **Leave them out** goes on with the others |
| Not well               | The line names the part that does not answer. After an update, **Roll back**. Otherwise look at `docker compose logs` on the server                                                                                  |
| A setup stopped        | Read the reason on the page, correct it and choose **Try again**. More is in `/opt/campusweave/install.log`                                                                                                          |
| Not reporting          | The agent or the machine is away. The school may still work. Open its address, then look at `journalctl -u campusweave-agent`                                                                                        |
| No **Roll back**       | There is no earlier release. If the form offers none, they cannot work on the newer database. Make a new release with the correction                                                                                 |
| The server was rebuilt | **Edit → Make a new code**, then run the command on it. The old key stops working. Put the [copies back](backups.md#when-the-server-is-lost) before the school uses it                                               |
| A bad release          | **Releases → Withdraw**. Nobody can install it any more                                                                                                                                                              |

An agent that stops in the middle of an update carries on from where it was. It never leaves people without a release.

## Copies of the database

The agent saves one every day and one before each database change, in `/opt/campusweave/backups`, and keeps the last seven. **They are on the same machine**, so they help after a mistake and not after a lost disk.

For that, choose a store under **Database backups** in the form or **Backups** in the line of a server. It then gets a full copy each day and every change within about five minutes, encrypted first and tested each week. A server can go back to any moment of the last 30 days, or come back on another machine. See [backups](backups.md).

## Rules for database changes

The whole guide is in [releases](releases.md#database-changes).

An update runs the old and the new app on one database for a while, so a migration may only add. To rename or remove something, add the new form in one release, move the data, and remove the old form in a later one, whose `--oldest` then rises. A migration waits at most 15 seconds for a lock and then gives up, so that a busy school is not held up.

## In the code

| Part                                                     | Where                                                                                                      |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Pages                                                    | `apps/platform/src/features/deployments`                                                                   |
| Rules, groups and approval                               | `packages/domain/src/fleet.ts`, `packages/contracts/src/fleet.ts` and migrations 110 to 113                |
| API for the team (`platform/fleet`) and agents (`fleet`) | `apps/api/src/fleet.controller.ts`                                                                         |
| Setting up a server                                      | `packages/domain/src/fleetSetup.ts`, `packages/integrations/src/ssh.ts`, `infra/fleet/install.sh`          |
| Bucket and key for a server                              | `packages/integrations/src/r2.ts`                                                                          |
| Stores and backups                                       | See [backups](backups.md#how-it-works)                                                                     |
| Which apps run                                           | `packages/contracts/src/products.ts`, `packages/workspace/zones.mjs`, `packages/domain/src/permissions.ts` |
| Agent                                                    | `infra/fleet/agent`: `update.mjs` holds the order of the steps and `docker.mjs` the work in Docker         |
| Image and server                                         | `infra/fleet/image`, `infra/fleet/stack`                                                                   |
| Build on GitHub                                          | `.github/workflows/images.yml` and `release.yml`, see [releases](releases.md)                              |
| Commands                                                 | `tools/fleet.mjs`                                                                                          |
| Tests                                                    | `tests/fleet-checks.mjs`, `tests/ssh.test.mjs`, `tests/fleet/*.e2e.mjs`, use cases OWN-05 to OWN-07        |

Each request of an agent is signed with a key that is made on its server and never leaves it. The portal keeps the public half, refuses a request that is older than the last one, and gives an agent only the work of its own server. The agent sends versions, health and free space, and nothing about a school's people.

## Not done yet

- A try of files or backups with a bucket at a real provider.
- Copies of the uploaded files. See [backups](backups.md#not-done-yet).
- Two-step sign-in or a fresh sign-in before an approval. Until then, turn on two-step sign-in for every owner.
- A message to you when an update pauses or a server goes silent. The page shows it.
- Totals of schools on other servers. The overview counts the schools in the portal's own database.
- Moving the records of a school that exists to its own server. Setting one up starts with an empty school.
- The current live site is not run this way. Moving it needs a planned evening, a full copy and a rehearsal.
- A try at a real provider. The rehearsal uses an Ubuntu machine in Docker, with its own certificate and no public address.
- ARM processors. The image is for Intel and AMD.
- A second machine. One server is still away while its machine is.
