# ADR-0002: How a school's database is copied away from its server

**Status:** Proposed. Built and tried on made-up servers. Not used for a real school
**Date:** 31 December 2026
**Deciders:** Shashank

## Context

Each school has its own server ([decision 1](0001-school-deployments.md)). Until now the only copies of its database were on the same machine. On 31 December 2026 Shashank put the move to Cloudflare R2 on hold, because a school's data may have to stay in India, and asked for two things: a choice of storage while deploying, and database backups in any store that speaks the S3 protocol.

What decides the design:

- A school enters fees and marks all day. Losing a day is a lot of work for many people. Losing five minutes is not.
- A mistake, such as a wrong import, is more likely than a lost disk. It needs a way back to a moment, not only to last night.
- The store may be anybody's. It must not be able to read the records of children.
- One machine with 8 GB runs everything, so the copying must be light. Nobody looks at each server every day.
- The provider can be Amazon, DigitalOcean, Oracle, Cloudflare or a store of the school, and may change.

## Decision

1. **The store is chosen for each server**, in the form that sets it up and later. The form says whether the data stays in India. Files and backups are two choices, in two buckets.
2. **WAL-G copies the database**: all of it each day and every change within about five minutes. A server can go back to any moment of the last 30 days, or as many as an owner chooses.
3. **Encrypted before it leaves the server**, with a key for each server. The portal keeps the key, and an owner can download it with everything else that a restore needs.
4. **Tested by itself.** Each week the server rebuilds the newest copy beside the school and reads all of it.
5. **A school never stops for its backups.** If the store is away for long, the server gives up the waiting changes before the disk is full, says so, and begins again with a full copy.
6. **The agent does it.** There is no new service, and the settings come with its next question to the portal.

## Options considered

| Dimension               | A: upload the daily `pg_dump` | B: WAL-G, chosen                      | C: pgBackRest                                       | D: a managed database         |
| ----------------------- | ----------------------------- | ------------------------------------- | --------------------------------------------------- | ----------------------------- |
| Lost with the server    | Up to a day                   | About five minutes                    | About five minutes                                  | About five minutes            |
| Back to a moment        | No, only to a night           | Yes                                   | Yes                                                 | Yes                           |
| What runs on the server | Nothing new                   | One program without other parts       | A program with libraries, so our own database image | Nothing                       |
| Any S3 store            | Yes                           | Yes                                   | Yes                                                 | No, the store of the provider |
| Encrypted by us         | With another tool             | Yes                                   | Yes                                                 | With the provider's key       |
| Cost                    | The store                     | The store                             | The store                                           | A second machine or more      |
| Who looks after it      | We                            | An open project with regular releases | Archived in April 2026, taken up by sponsors in May | The provider                  |

- **A** is what we had, one step further. We keep it on the server as a second way that depends on nothing else.
- **C** is as able and well known. It was [archived in April 2026](https://thebuild.com/blog/2026/04/30/after-pgbackrest/) and [rescued by sponsors in May](https://bex.co/blog/2026/07/28/pgbackrest-archived-rescued-bus-factor-postgres-backup). It is alive again, and too fresh a rescue to build on.
- **D** ties each school to a provider, against decision 1.
- Barman wants a backup machine of its own, which is one more thing to run.

## Trade-offs

- WAL-G is built by us from its source at a fixed commit, which adds minutes to a build of the image. In return nothing is fetched from anywhere when a server is set up.
- The server's key can also delete, because the server cleans up old copies. Somebody who takes over the server could delete them. Versioning at the provider covers this, and the [guide](../backups.md#choosing-a-store) asks for it.
- The portal knows the keys of every store, encrypted. The other way, keys only on the server, would lose them with the server.
- After a restore to a moment, everything entered later is gone. The old database stays beside it, but putting single records across is work by hand.
- The weekly test uses disk for a second database for a while. Without enough space it is left out and the page says so.

## What follows

- Easier: a school can be brought back on another machine, at another provider, in minutes.
- Harder: an owner has one more thing to keep safe, the recovery file.
- To look at again: a store that only takes and never deletes, when there are more than a few schools. A second database that follows the first, when a school cannot wait for a restore. Copies of only what changed since the day before, when a daily full copy takes over an hour. pgBackRest or the backups inside PostgreSQL itself, if WAL-G stops being looked after.

## Still to do

1. Try it with a bucket at a real provider.
2. Copies of uploaded files.
3. A message to the team when a backup fails.
