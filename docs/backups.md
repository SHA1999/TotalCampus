# Backups of a school's database

Each [school server](fleet.md) copies its database to a store that you choose: Amazon S3, DigitalOcean Spaces, Oracle Cloud, Cloudflare R2 or any other that speaks the S3 protocol. The reasons for this design are in [decision 2](decisions/0002-database-backups.md).

It was tried on made-up servers with two S3 programs of our own, SeaweedFS and Garage. It has not been tried at a real provider yet, and the live test site does not use it.

## What you get

| Question                             | Answer                                                                                                                                              |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| What is copied                       | The school's records, the sign-in with its accounts, and the keys and settings of the server                                                        |
| What is not                          | Uploaded files, if they are on the server's own disk. In a store of their own they are safe from the loss of the server, but not from being deleted |
| How much can be lost with the server | The last five minutes or so. Each change goes to the store when 16 MB have come together, and after five minutes at the latest                      |
| How far back                         | 7, 14, 30, 90 or 365 days, to any moment in between. 30 to begin with                                                                               |
| Who can read the copies              | Nobody without the recovery file or the owner portal. They are encrypted on the server first, with a key that only this server and the portal have  |
| How do you know that they work       | Once a week the server fetches the newest copy, builds a second database from it, reads every table and deletes it again. The page shows when       |
| What the school notices              | Nothing. The database stays open during a copy                                                                                                      |

The server also keeps its last seven daily copies on its own disk, as before. They are quick to use after a small mistake and also exist without a store.

## Choosing a store

1. At the provider, make a **private bucket for this one school** and a key that may read, write and delete **in this bucket only**. Do not use the bucket of the uploaded files.
2. Turn on versioning or a lock for deleted objects, if the provider has it, for a week or two. Somebody who breaks into the server has the key and could delete the copies. With versioning they stay recoverable.
3. Choose **Deployments → Set up a server**, or **Backups** in the line of a server that runs already. Enter the provider, region, bucket and keys. The portal writes, reads and deletes a small trial file before it saves.
4. Choose **Backups → Download recovery file** and keep it in a password manager. It is the only way in if both the portal and the server are lost. Whoever has it can read the school's records.

A different provider than the one of the server is safer: one closed account then does not take both.

| Provider            | Regions in India                         | The key                                                                                                               |
| ------------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Amazon S3           | Mumbai, Hyderabad                        | An IAM user with `s3:ListBucket` on the bucket and `s3:GetObject`, `s3:PutObject`, `s3:DeleteObject` on what is in it |
| DigitalOcean Spaces | Bangalore                                | A Spaces key limited to the bucket, with read, write and delete                                                       |
| Oracle Cloud        | Mumbai, Hyderabad                        | A customer secret key of a user who may manage objects in this bucket. The namespace is asked for too                 |
| Cloudflare R2       | None. Its place is a wish and no promise | An R2 token with Object Read and Write on the bucket. The account ID is asked for too                                 |
| Another S3 store    | Ask the provider                         | The address must begin with https                                                                                     |

### Does the data have to stay in India?

The form says under each choice whether the data stays there. As far as we read the [Digital Personal Data Protection Rules of 2025](https://www.scconline.com/blog/post/2025/12/26/digital-personal-data-protection-rules-2025-key-highlights/), most organisations may keep personal data abroad, unless the government restricts it, and only those named as significant may be told to keep some of it in India. A school, its board or a state can ask for more in a contract. Mumbai, Hyderabad or Bangalore avoids the question. This is not legal advice. [Cloudflare](https://developers.cloudflare.com/r2/reference/data-location/) can bind a bucket to the EU or the US, and not to India.

## Putting a copy back

Everything runs on the server, as root. The first command changes nothing. It builds a second database from the copies and shows what is in it.

```
cd /opt/campusweave-agent
./node agent/agent.mjs restore --time 2026-12-31T10:30:00+05:30
./node agent/agent.mjs restore --time 2026-12-31T10:30:00+05:30 --replace
```

`--time` is the last moment to keep, with its time zone. Without it, everything in the store comes back. `--replace` closes the school, puts the copy in place, starts the school again and checks it. Everything entered after that moment is gone from the open database. The old one stays on the server as the Docker volume `campusweave_before_restore`, until the next restore. A moment later than the last copy brings back all there is.

In the rehearsal a small school was open again after 19 seconds. A large one takes as long as its download.

### When the server is lost

1. Rent a new one and point the school's address to it.
2. In the portal choose **Edit → Make a new code** for the server and run the command on the new machine. Then install the school's release with **Update servers**. The machine gets the same backup settings.
3. Run on it:
   ```
   cd /opt/campusweave-agent
   ./node agent/agent.mjs restore
   ./node agent/agent.mjs restore --replace
   ```
   The new machine may have begun copies of its own empty database. The command then lists both with their dates and asks for `--from` with the number of the older one. The keys of the old server come back with the copy.
4. If the portal is lost too, put the recovery file on the server and add `--recovery <file>` to both commands. Then delete the file there.
5. Look at a few records, then open **Backups** in the portal. A new full copy starts by itself.

## When something goes wrong

**Deployments → Servers** shows **Failing** with the reason. It also says so if there was no full copy for a day and a half.

| What you see                              | What to do                                                                                                                             |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| The latest changes do not reach the store | Look whether the provider works, the bill is paid and the key still exists. The server tries again by itself and catches up            |
| The restore test failed                   | Take it seriously. `last-failure.log` and `journalctl -u campusweave-agent` on the server say more. The next full copy is tested again |
| A key has to be changed                   | **Backups**, enter the new keys, **Save**. The bucket, the folder and the encryption stay                                              |
| Another provider                          | **Backups**, choose it. The server begins there with a full copy. The old copies stay where they are until you delete them             |

If a store is away for long, the changes that wait would fill the disk and stop the school. Past 4 GB, or with less than 3 GB free, the server lets them go, makes a new full copy as soon as the store is back, and can then not go back to moments in the gap.

## How it works

```
 School server                                                        The store you chose
┌──────────────────────────────────────────────┐
│ PostgreSQL ── each 16 MB or 5 minutes ──▶ WAL-G ── encrypted ──▶  .../wal_005/
│            ── every day, all of it ─────▶ WAL-G ── encrypted ──▶  .../basebackups_005/
│ keys and settings ── with each full copy ▶ WAL-G ── encrypted ──▶  .../keys/
│                                              │
│ weekly test ◀── second database ◀───────────────────────────────  the newest copy
│ agent ── state and problems ──▶ owner portal ── settings ──▶ agent
└──────────────────────────────────────────────┘
```

[WAL-G](https://github.com/wal-g/wal-g) does the copying. The release image carries it, built from its source at a fixed commit. The folder of a server is `campusweave/<name>-<id>/<number of the database>`, so a database that was rebuilt never writes over an older one.

| Part                                   | Where                                                                                                 |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Timetable, tests and problems          | `infra/fleet/agent/copies.mjs`                                                                        |
| Putting back                           | `infra/fleet/agent/docker.mjs`, `restore` in `agent.mjs`                                              |
| What runs in the database container    | `infra/fleet/stack/copies-*.sh`                                                                       |
| Providers and regions                  | `packages/contracts/src/stores.ts`                                                                    |
| Settings, trial file and recovery file | `packages/domain/src/fleetBackups.ts`, migration 113                                                  |
| Tests                                  | `tests/fleet/server.e2e.mjs`, `tests/fleet/school.e2e.mjs`, `tests/fleet-checks.mjs`, use case OWN-07 |

The portal keeps the keys of the stores encrypted with its own `media.key`. An agent gets the settings of its own server only.

## Not done yet

- A try with a bucket at Amazon, DigitalOcean, Oracle or Cloudflare.
- Copies of uploaded files. Until then choose a store for them, with versioning.
- Backups of the owner portal's own database, and of the live test site. Neither runs on this server setup.
- A message to you when a backup fails. The page shows it.
- A second key that can only add and never delete, for the server. The server cleans up old copies itself today.
