# Parts, releases and database changes

How the app becomes an image, what is stored when something changes, how far a school can go back, and how a database change reaches a school. Servers and updates are in [school servers](fleet.md). The reasons are in [decision 3](decisions/0003-parts-and-database-changes.md).

## From a push to a school

```
push to work ──▶ Store changed parts ──▶ registry        only parts that it does not have yet
                                            │
Run "Release image" with a version ────────▶│ joins the 15 parts to two images, builds nothing, takes seconds
                                            │
pnpm fleet release (release.key, your computer)          signs the digests and the database change
                                            │
owner portal: approve ──▶ agent on each server ──▶ copy, database change, new app beside the old one, switch
```

A push never reaches a school. Only a release that you signed and approved does.

## Parts

A release is made of 15 parts that lie on each other. They are joined to two images with one version:

| Image         | Tag             | Holds                              | Goes to                  |
| ------------- | --------------- | ---------------------------------- | ------------------------ |
| School image  | `1.4.0`         | Every part except the owner portal | Every school             |
| Company image | `1.4.0-company` | Every part                         | The company's own server |

The parts are the same files in both, so the second image takes no room. Only the signed digests count on a server, and the agent takes the one that fits the server's apps. Each part is an image of its own in `ghcr.io/<owner>/campusweave`, with a tag such as `crm-0d1b710513f310dc`. The letters after the name say what the part was made from: its files, the files of our packages that it uses, and the list of libraries.

| Part                                                                         | Size           | Is made again when                                       |
| ---------------------------------------------------------------------------- | -------------- | -------------------------------------------------------- |
| `base`                                                                       | 81 MB          | Node has a new image, such as a security update          |
| `copies`                                                                     | 19 MB          | We take a new WAL-G, the backup program                  |
| `modules`                                                                    | 148 MB         | `pnpm-lock.yaml` or the dependencies of a package change |
| `tools`                                                                      | 0.1 MB         | `tools`, `infra` or the root `package.json` change       |
| `crm`, `erp`, `hrms`, `lms`, `platform`, `portal`, `web`, `api` and `worker` | 21 MB together | The app changes, or a package that it is made from       |
| `packages`                                                                   | 1.3 MB         | A file in `packages` changes, except SQL                 |
| `database`                                                                   | 0.2 MB         | A database change is added                               |

`tools/parts.mjs` works out the names from one commit and asks the registry for each. What is there is not built. So:

- A change in `apps/crm` stores `crm` and nothing else.
- A new file in `packages/database/migrations` stores `database`, without building an app.
- A change in `packages/ui` stores every web app, because they all contain it, and not `api` or `worker`.
- A change in `docs` or `tests` does not start the workflow.
- Going back to older code finds its parts again.

A new library rebuilds every app. That is more than needed and always right.

To see the names without building, run `pnpm fleet parts`. To try it with a registry on your computer:

```
docker run -d -p 5077:5000 registry:2
pnpm fleet parts --push 127.0.0.1:5077/campusweave
pnpm fleet image --version 0.0.1 --push 127.0.0.1:5077/campusweave
```

It builds the last commit, so commit first.

## Going back

A rollback opens an earlier release and leaves the database alone.

- **On each server** the agent keeps the last five releases next to the one that is open. Choose **Deployments → Servers → Roll back** and then the version. It needs no download. Older images are deleted after each update, once the old slot has closed.
- **In the registry** the newest six releases stay, with their parts. The workflow **Clean up images** runs on Sundays at 02:00 in India and deletes other releases and parts that are older than a week. GitHub can bring one back for 30 days. Start it by hand without **Delete** to see a list only.

A release can be opened again only if it can work on the database as it is now. The form leaves out the ones that cannot, and says so. This is why database changes only add, see below.

If a server runs a release that is older than the newest six, it keeps working and keeps its own images. To set that server up again on a new machine, use a newer release.

## Database changes

Our migrations do what Liquibase does in a Java project, without another program on the server:

| Liquibase                | Here                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------ |
| Changelog and changesets | Numbered SQL files in `packages/database/migrations`                                       |
| `DATABASECHANGELOG`      | The table `public.migrations`: name, checksum, when, by which release and how long it took |
| `DATABASECHANGELOGLOCK`  | A lock in PostgreSQL that ends by itself when the connection does                          |
| `update`                 | The agent runs it in an update. By hand `node tools/database.mjs migrate`                  |
| `status`                 | `node tools/database.mjs status`                                                           |
| Checksum validation      | At every run, and in the checks of each push, before the file gets anywhere                |
| Changelog in Artifactory | The part `database` in the registry, inside a signed release                               |
| `rollback`               | Not for a school in use. Go back to an earlier app, or correct it with a new change        |

A file can change the structure (DDL), the data (DML) or both. All new files of a release are applied in one transaction: either all of them are in place afterwards, or none.

### To deploy only a database change

1. Add a file with the next number, and push. Only the part `database` is stored.
2. Make a release as usual. Its image has one new part, a fifth of a megabyte.
3. Approve it. Each server copies its database, makes the change and opens the release.

There is no way around a release. So it is always known which app was tested with which database, and every change has a signature, an approval and a copy from before.

### Look before an update

On a school's server, with the release that is open now:

```
cd /opt/campusweave
docker compose --env-file site.env --env-file images.env run --rm tools node tools/database.mjs status
```

It says what is in place, since when and by which release, and what would be made next. It changes nothing.

### Rules

1. **Never edit or rename a file that is on `work`.** The check **database-changes** refuses it. Add another file.
2. **Only add.** The old and the new app use one database during an update and after a rollback. To rename or remove something, add the new form in one release, move the data, and remove the old form when no kept release uses it, so after five releases. The command that signs a release names files that drop, rename or tighten something.
3. **Keep changes of data short.** A file that rewrites a large table holds its rows until the end, and the school waits. Time it on a copy first. Move a large table in steps from the worker, and add the strict rule in a later release.
4. **A change waits at most 15 seconds for a lock.** Then the update stops with nothing changed, and can be tried again.

## In the code

| Part                                          | Where                                                                                         |
| --------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Names of the parts, join, what may be deleted | `tools/parts.mjs`                                                                             |
| Talking to a registry                         | `tools/registry.mjs`                                                                          |
| Stages that build the parts                   | `infra/fleet/image/Dockerfile`                                                                |
| Commands                                      | `tools/fleet.mjs`: `parts`, `image`, `tidy`, `guard`, `release`                               |
| Workflows                                     | `.github/workflows/images.yml`, `release.yml`, `tidy.yml`, and `database-changes` in `ci.yml` |
| Kept releases on a server                     | `infra/fleet/agent/update.mjs`, `docker.mjs`, migration 114                                   |
| Database changes                              | `tools/database.mjs`, `tools/migrations.mjs`                                                  |
| Tests                                         | `tests/releases.test.mjs`, `tests/fleet-checks.mjs`, `tests/fleet/server.e2e.mjs`             |

## Not done yet

- A test that opens the release before on the database of the new one, for every push. Today the rule "only add" is checked by a list of words and by you.
- Updating one app on a server while the others stay. All apps of a release start together, beside the old ones.
- A release on a real school's server.
