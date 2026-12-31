# Object storage

PostgreSQL keeps the record of each file: its name, type, size, owner, school and object key. The contents are in object storage. MinIO is used for development, Oracle Cloud Infrastructure (OCI) Object Storage for production. Use fictional data only in the demo.

## Start it

You need Docker Desktop, or Docker Engine with Compose. `pnpm dev` starts MinIO together with the rest. The first run generates keys in `.local/storage/storage.env`, creates the private bucket `school-platform` and a key for the application that can use only that bucket, and moves any files still in PostgreSQL.

| Command              | What it does                                                                                                             |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `pnpm storage:start` | Start MinIO, create the bucket, write the app's settings to `.local/demo/storage.env` and move old files. Safe to repeat |
| `pnpm storage:stop`  | Stop the container and keep its files                                                                                    |
| `pnpm storage:reset` | Delete the development container **and every file in it**                                                                |
| `pnpm storage:move`  | Move file contents still in PostgreSQL                                                                                   |
| `pnpm storage:check` | Compare the records with the stored files and change nothing                                                             |
| `pnpm storage:clean` | Delete stored files that no record uses and that are over a day old                                                      |

The API is at http://127.0.0.1:9000 and the console at http://127.0.0.1:9001. The console sign-in is `MINIO_ROOT_USER` and `MINIO_ROOT_PASSWORD` in `.local/storage/storage.env`. Files are kept in a Docker volume, so they survive a restart. If a port is taken, set `TC_STORAGE_PORT` and `TC_STORAGE_CONSOLE_PORT` before the first start.

To run Compose by hand, copy `infra/storage/storage.env.example`, fill it in and run:

```
docker compose --env-file .local/storage.env -f infra/storage/compose.yml up --detach
```

The apps run on the host and use the loopback port. An app container that joins the network `totalcampus-storage` reaches MinIO at `http://minio:9000`.

`pnpm dev:local` needs no Docker. It keeps files in `.local/demo/files` through a third provider, `filesystem`, which is refused in production. The next `pnpm storage:start` copies those files to MinIO. Files added in MinIO do not open in `pnpm dev:local`.

## Settings

The API and the worker read these at startup. They list every missing setting by name, then open the bucket, and stop if either step fails. `STORAGE_PROVIDER` in the environment overrides the generated local settings.

| Provider     | Settings                                                                                                                                                                                                              |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `minio`      | `STORAGE_ENDPOINT`, `STORAGE_BUCKET`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`. Optional: `STORAGE_REGION` (`us-east-1`), `STORAGE_FORCE_PATH_STYLE` (`true`). With `TC_ENV=production` the endpoint must use https |
| `oci`        | `OCI_NAMESPACE`, `OCI_REGION`, `OCI_BUCKET` and `OCI_AUTH`                                                                                                                                                            |
| `filesystem` | `STORAGE_DIRECTORY`, for the offline demo and tests. A [school server](fleet.md) with only one machine uses it too, with `STORAGE_SINGLE_SERVER=1`                                                                    |

`OCI_AUTH` chooses how OCI knows the server:

| Value                | Use it when                                     | Also needs                                                                                                                          |
| -------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `api_key` (default)  | The server is outside OCI                       | `OCI_TENANCY_OCID`, `OCI_USER_OCID`, `OCI_FINGERPRINT`, `OCI_PRIVATE_KEY_PATH`, and `OCI_PRIVATE_KEY_PASSPHRASE` if the key has one |
| `instance_principal` | It runs on an OCI compute instance              | A dynamic group                                                                                                                     |
| `workload_identity`  | It runs in OCI Kubernetes Engine                | A policy for the service account                                                                                                    |
| `resource_principal` | It runs in OCI Functions or Container Instances | A dynamic group                                                                                                                     |

Prefer one of the last three in OCI, because there is no key to store.

## Production on OCI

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

`campus.onboardings.identity_sealed` is an encrypted identity number, not a file, so it stays. CSV imports are read in the browser and never stored. [Profile photos](profile-photos.md) were added later and have always been in object storage. School logos and attachments on expenses, assets, notices and messages do not exist in the product yet.

### Moving an existing database

1. Back up the database.
2. Apply migration 042. From then on the API cannot write file contents to PostgreSQL. Files not yet moved still open.
3. Run `pnpm storage:move`. It copies each file, reads it back, compares it, and only then clears the database copy. It can be stopped and run again.
4. Run `pnpm storage:check`. It should report 0 missing.
5. PostgreSQL reuses the freed space by itself. To return it to the disk, run `VACUUM FULL` on the three tables while the apps are stopped.

The `payload` columns stay, empty, until every environment has moved. A later migration can then drop them. To go back to an older release after the move, restore the backup, because older code cannot read object storage.

The tools use the local database that `tools/database.mjs` manages. Hosting the school database in production is not packaged yet, and the move will need its connection settings then.

## Add a provider

Write an adapter for `ObjectStorage`, add its settings to `config.ts` and a case to `openStorage`, then run `tests/storage/contract.mjs` against it. AWS S3 uses the same protocol as MinIO, so `minio.ts` is the starting point.

## Tests and limits

`pnpm test` runs the provider contract on the offline provider and on a stand-in for the OCI API, and the full API journey on the offline provider. `pnpm test:storage` runs the contract on a real MinIO in Docker, with an outage and a restart.

- The OCI provider has not been run against a real OCI tenancy. Test the credentials and the policy in a trial bucket first.
- MinIO no longer publishes new community images. The pinned September 2025 image is for development on loopback only.
- Uploads are not scanned for viruses.
- There is no tool to rotate `media.key`.
