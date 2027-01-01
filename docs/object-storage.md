# Object storage

PostgreSQL keeps the record of each file: its name, type, size, owner, school and object key. The contents are in object storage. For each school server you choose where that is: its own disk, or a private bucket at Amazon, DigitalOcean, Oracle, Cloudflare R2 or any other S3 store. A developer's computer uses a folder. Moving every server to R2 is on hold since 31 December 2026, because a school's data may have to stay in India and [Cloudflare does not promise that](https://developers.cloudflare.com/r2/reference/data-location/). Copies of the database are in [backups](backups.md). Use fictional data only in the demo.

## On a developer's computer

There is nothing to start. `pnpm dev` keeps files in `.local/demo/files`. If an earlier version kept them in MinIO, `pnpm dev` copies them over once, compares each and says how to remove the old container.

| Command                | What it does                                                                                                   |
| ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| `pnpm storage:bucket`  | Make a private R2 bucket with a key that opens only this one, and write the settings to a file                 |
| `pnpm storage:copy`    | Copy every file from one store to another, read each copy back and compare it. Deletes nothing. Safe to repeat |
| `pnpm storage:move`    | Move file contents still in PostgreSQL                                                                         |
| `pnpm storage:check`   | Compare the records with the stored files and change nothing                                                   |
| `pnpm storage:clean`   | Delete stored files that no record uses and that are over a day old                                            |
| `pnpm storage:prepare` | Part of `pnpm dev`: takes files over from MinIO and PostgreSQL, if there are any                               |

## A school server from the owner portal

**Deployments → Set up a server** asks where uploaded files go. For a store, make a private bucket and a key that opens only this bucket at the provider first, then enter the provider, region, bucket and keys. The portal tries them with a small file before it goes on. The server gets the settings with its first job and keeps them in `files.env`. The portal forgets the keys then.

On the server's own disk the files are encrypted too, but they are lost with the machine: the database backups do not include them.

## Cloudflare R2

### Once: the account

1. Turn on R2 on the [R2 page](https://dash.cloudflare.com/?to=/:account/r2/overview) of the Cloudflare account. It needs a payment method. In December 2026 the first 10 GB, 1 million writes and 10 million reads a month were free, a GB more cost $0.0185 a month from 1 January 2027, and downloads were free ([prices](https://developers.cloudflare.com/r2/pricing/)). The free part is for the whole account and not for each school.
2. Make an [account API token](https://dash.cloudflare.com/?to=/:account/api-tokens) with **Workers R2 Storage: Edit** and **Account API Tokens: Edit**. This token can make other tokens, so treat it like the password of the account. Allow it only from the address of the server that uses it (**Client IP Address Filtering**). A Cloudflare account that holds nothing but files is safer still, because the token then cannot reach your domains.

### A bucket made by the portal

Put the account and the token in `cloudflare.json` in `TC_HOME` of the owner portal, readable only by the app:

```json
{ "account": "0123456789abcdef0123456789abcdef", "token": "...", "location": "apac" }
```

The form then also offers **In a new bucket of our Cloudflare R2 account**. The portal makes a bucket such as `campusweave-green-0a1b2c3d` near the `location` (`apac`, `weur`, `eeur`, `enam`, `wnam` or `oc`) and a key that opens only this bucket. The server gets both with its first job and keeps them in `files.env`. The portal forgets the key then. The token never leaves the portal.

Removing a server from the portal leaves its bucket and key as they are, because the school may still use the machine. When it no longer does, delete the bucket and the token of the same name at Cloudflare.

### Any other server

Put `CLOUDFLARE_API_TOKEN` in `.local/integrations.env` and run:

```
pnpm storage:bucket --name campusweave-test --out .local/r2-test.env
```

It adds random characters to the name, writes the settings to that file and checks that the key works. Without `--out` it writes `storage.env` in `TC_HOME`, which `pnpm dev` uses from then on. If the token sees more than one account, add `CLOUDFLARE_ACCOUNT_ID`.

### Moving a server that has files

Works for MinIO, a folder and any other store in the table below. `old.env` and `new.env` hold the `STORAGE_` settings of each.

1. `pnpm storage:bucket --name <name> --out new.env`
2. While the school works: `pnpm storage:copy --from old.env --to new.env`
3. Stop the API and the worker, and run the same command again. It copies only what came in meanwhile.
4. Replace the `STORAGE_` settings of the API and the worker with those in `new.env` and start them. They refuse to start if the bucket does not open.
5. `pnpm storage:check` with the new settings. It should report 0 missing. Then open a few files in the app.
6. Keep the old store for a week or so. To go back, copy from `new.env` to `old.env` first, because of the files that were added since.

On a school server run them inside its tools container, with the two files in `/opt/campusweave/home`:

```
docker compose --env-file site.env --env-file images.env run --rm tools node tools/storage.mjs copy --from /home/campus/old.env --to /home/campus/new.env
```

## Settings

The API and the worker read these at startup. They list every missing setting by name, then open the bucket, and stop if either step fails. `STORAGE_PROVIDER` in the environment wins over `storage.env` in `TC_HOME`.

| Provider     | Settings                                                                                                                                                                                                                    |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `r2`         | `STORAGE_ENDPOINT` (`https://<account>.r2.cloudflarestorage.com`), `STORAGE_BUCKET`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`                                                                                             |
| `s3`         | The same four, for any other store that speaks the S3 protocol. Optional: `STORAGE_REGION` (`us-east-1`), `STORAGE_FORCE_PATH_STYLE` (`true`). `minio` is the old name and still works, for a server that has not moved yet |
| `oci`        | `OCI_NAMESPACE`, `OCI_REGION`, `OCI_BUCKET` and `OCI_AUTH`, for Oracle Cloud                                                                                                                                                |
| `filesystem` | `STORAGE_DIRECTORY`. In production also `STORAGE_SINGLE_SERVER=1`, for a [school server](fleet.md) without a bucket                                                                                                         |

With `TC_ENV=production` an endpoint must use https.

`OCI_AUTH` chooses how OCI knows the server:

| Value                | Use it when                                     | Also needs                                                                                                                          |
| -------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `api_key` (default)  | The server is outside OCI                       | `OCI_TENANCY_OCID`, `OCI_USER_OCID`, `OCI_FINGERPRINT`, `OCI_PRIVATE_KEY_PATH`, and `OCI_PRIVATE_KEY_PASSPHRASE` if the key has one |
| `instance_principal` | It runs on an OCI compute instance              | A dynamic group                                                                                                                     |
| `workload_identity`  | It runs in OCI Kubernetes Engine                | A policy for the service account                                                                                                    |
| `resource_principal` | It runs in OCI Functions or Container Instances | A dynamic group                                                                                                                     |

Prefer one of the last three in OCI, because there is no key to store.

## Oracle Cloud instead

1. Create a private bucket. Turn on object versioning if you need to recover deleted files, and then add a lifecycle rule that removes old versions. Without that rule, files deleted for retention stay in the old versions.
2. Give the app access to this bucket only, for example for a dynamic group:

   ```
   Allow dynamic-group campus-app to read buckets in compartment school where target.bucket.name='school-platform'
   Allow dynamic-group campus-app to manage objects in compartment school where target.bucket.name='school-platform'
   ```

   Signed addresses also need `PAR_MANAGE` on the bucket. No screen uses them today.

3. Fill in a copy of `infra/storage/production.env.example` outside the repository.
4. Back up `media.key` separately from the database and the bucket. Without it no file can be opened, and neither can the bank and tax numbers of staff.

## How files are kept

`packages/storage` defines `ObjectStorage`: upload, download, delete, exists, info, list, signed upload and download addresses, and multipart uploads. Only this package imports a storage SDK, and `tests/architecture.test.mjs` checks that. `packages/domain/src/objects.ts` is the one place that feature code uses.

| Topic        | Behaviour                                                                                                                                                          |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Keys         | `school/area/record/random`. A database constraint ties each key to its own school and record                                                                      |
| Encryption   | Files are encrypted with AES-256-GCM before they leave the server, as they were in PostgreSQL. The store never sees a name, a type or readable contents            |
| Access       | The browser asks the API, which checks the session, role and row security on every request, then decrypts and sends the file                                       |
| Large files  | Learning files arrive in 4 MB parts and each part is one object. An interrupted upload continues, and video can seek without reading the whole file                |
| Failed saves | If the transaction fails, the new object is deleted. If the server crashes at that moment an encrypted object can stay behind, and `pnpm storage:clean` removes it |
| Deletion     | Deleting, expiring or clearing a record queues its object in the same transaction. The worker deletes it, and tries again later if the store does not answer       |
| Outage       | Uploads and downloads answer "File storage is not available" and nothing is saved. Other screens keep working                                                      |

Because files are encrypted by the app, a signed address would give the browser unreadable bytes. The signing methods are there for future content that the store may serve directly, such as a public school logo.

## What was moved

| Content                                     | Table                         | Before          |
| ------------------------------------------- | ----------------------------- | --------------- |
| CRM attachments and call recordings         | `campus.media`                | `payload bytea` |
| Lesson, lecture, classwork and answer files | `campus.learning_file_parts`  | `payload bytea` |
| Admission and KYC documents                 | `campus.onboarding_documents` | `payload bytea` |

`campus.onboardings.identity_sealed` is an encrypted identity number, not a file, so it stays. CSV imports are read in the browser and never stored. [Profile photos](profile-photos.md) and [video captions](learning.md#captions) were added later and have always been in object storage. School logos and attachments on expenses, assets, notices and messages do not exist in the product yet.

### Moving an existing database

1. Back up the database.
2. Apply migration 042. From then on the API cannot write file contents to PostgreSQL. Files not yet moved still open.
3. Run `pnpm storage:move`. It copies each file, reads it back, compares it, and only then clears the database copy. It can be stopped and run again.
4. Run `pnpm storage:check`. It should report 0 missing.
5. PostgreSQL reuses the freed space by itself. To return it to the disk, run `VACUUM FULL` on the three tables while the apps are stopped.

The `payload` columns stay, empty, until every environment has moved. A later migration can then drop them. To go back to an older release after the move, restore the backup, because older code cannot read object storage.

## Add a provider

Write an adapter for `ObjectStorage`, add its settings to `config.ts` and a case to `openStorage`, then run `tests/storage/contract.mjs` against it. A store that speaks the S3 protocol needs no adapter: use `s3`.

## Tests and limits

`pnpm test` runs the provider contract on the offline provider and on a stand-in for the OCI API, and the full API journey on the offline provider. `pnpm test:storage` runs it on Cloudflare's own local version of R2 (Wrangler), with a copy from another store, an outage and a restart. With `TC_TEST_STORAGE_ENV=<settings file>` it uses a real, empty bucket instead.

- The OCI provider has not been run against a real OCI tenancy. Test the credentials and the policy in a trial bucket first.
- R2 itself has not been tried yet, because it was not turned on in the account when this was built. Cloudflare calls its local version experimental. Run the test on a real bucket before a server uses one.
- A copy in R2 is not a backup. R2 keeps no older versions, so a file that is deleted is gone.
- Uploads are not scanned for viruses.
- There is no tool to rotate `media.key`.
