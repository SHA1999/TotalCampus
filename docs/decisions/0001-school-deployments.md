# ADR-0001: How CampusWeave is installed and updated for each school

**Status:** Proposed. Built and tried on made-up servers. Not used for a real school
**Date:** 31 December 2026
**Deciders:** Shashank

## Context

CampusWeave is to be sold to many schools. Shashank decided on 31 December 2026 that each school runs on a separate server with its own database, at the provider that the school wants. Google Cloud is only for tests. Images are in the GitHub registry, and a school may take only some of the apps. Today one server holds every school, and an update means a build on that server and under a minute offline for everybody. The [fleet plan](../fleet-plan.md) and its lab show the goal: one place where the company sees each school's server, installs a new version and takes it back.

What decides the design:

- One server with 2 processors and 8 GB carried one school of 1,000 students in the [load tests](../load-tests.md), and not reliably two.
- Schools hold records of children. A mistake or a break-in at one school should not reach another.
- A very small team runs this. Fewer moving parts matter more than the last bit of availability.
- An update must not close a school, and there must be a way back that loses nothing.
- The owner portal already has the team, roles, schools and activity.

## Decision

1. **One portal.** Deployments is a page of the owner portal. The lab's Python console stays a lab.
2. **A server for each school, at any provider.** It has its own database, app, worker, sign-in and certificates. It needs an empty Linux machine and no service of the provider.
3. **One connection to begin, then servers ask.** The portal connects once over SSH, with details that it does not keep, and installs an agent. From then on the agent calls the portal over HTTPS, and installs only a release signed with a key that the portal does not have. A command to paste does the same where the portal cannot connect.
4. **One image for everybody**, in the GitHub registry and named by its digest, with two places on each server and an exchange of traffic between them. A setting of the server says which apps run. The ERP is always one of them. _Since 1 January 2027 it is joined from parts, see [decision 3](0003-parts-and-database-changes.md)._
5. **Groups with a stop.** Test servers, then 2, 8, 20 and the rest. A failure pauses everything after it.
6. **Way back by rule.** Database changes only add. Each release says the oldest database change that it and its predecessors accept, and a rollback never restores a database.
7. **Files in Cloudflare R2**, decided by Shashank on 31 December 2026. Each server gets a private bucket and a key that opens only this bucket. The app encrypts files before they leave the server. No server runs a storage program such as MinIO. _Changed the same evening: the store is chosen for each server, see [decision 2](0002-database-backups.md)._

## Options considered

### Where schools run

| Dimension          | A: all schools on one server                 | B: a server for each school, chosen | C: large schools alone, small ones together |
| ------------------ | -------------------------------------------- | ----------------------------------- | ------------------------------------------- |
| Complexity         | Low                                          | Medium                              | Medium                                      |
| Cost               | Lowest, until the server is full             | About $59 a month for each school   | About $59 a month, shared by small schools  |
| Scalability        | Ends at 1 or 2 schools of 1,000 on this size | Grows by adding servers             | Grows by adding servers                     |
| One school's fault | Reaches everybody                            | Stays there                         | Reaches the schools that share              |
| Familiarity        | As today                                     | New: agent, image                   | New: agent, image                           |

The price is an `e2-standard-2` in Mumbai at list price in December 2026, from [a public price list](https://gcloud-compute.com/e2-standard-2.html), without disk, traffic, copies or tax. A one-year commitment brings it to about $37.

- **A.** For: nothing new to run. Against: one update, one fault and one limit for everybody.
- **B.** For: clear limits, its own update time, easy to hand over or delete. Against: a small school pays for a machine that it hardly uses.
- **C.** For: small schools share the cost. Against: schools that share also share an update time and a fault.

### How a school gets only some apps

- **An image for each combination.** For: smaller images. Against: 16 of them to build, sign and test for every release, and a new installation when a school adds an app.
- **A setting on one image, chosen.** For: one thing to build, sign and test, and a school adds an app in a minute. Against: a school that takes only the ERP still downloads the rest, about 250 MB in all.

### How an update reaches a server

| Dimension          | A: the portal connects by SSH  | B: Kubernetes                   | C: an agent asks for work, chosen                  |
| ------------------ | ------------------------------ | ------------------------------- | -------------------------------------------------- |
| Complexity         | Low                            | High                            | Medium                                             |
| Cost               | None                           | A control plane and more memory | None                                               |
| Scalability        | Slow beyond tens of servers    | Highest                         | Hundreds of servers                                |
| Familiarity        | Known                          | New                             | Docker and Node, both in use                       |
| Portal broken into | Gives commands on every server | Gives the cluster               | Can only offer releases that were signed elsewhere |
| Open ports         | SSH on each server             | Control plane                   | None beyond the website                            |

- **A.** For: the least code. Against: the portal holds the keys to every school.
- **B.** For: a standard with everything in it. Against: too much for one person to run, and a school still needs one database.
- **C.** For: a school keeps working without the portal. Against: our own agent, about 700 lines, that we have to maintain.

### Where uploaded files are

| Dimension   | A: MinIO on each server            | B: the server's own disk           | C: Cloudflare R2, a bucket for each server, chosen        |
| ----------- | ---------------------------------- | ---------------------------------- | --------------------------------------------------------- |
| Complexity  | One more program to run and update | None                               | A key for each server                                     |
| Cost        | Memory and disk of the server      | Disk of the server                 | 10 GB free for the account, then about $0.02 a GB a month |
| Scalability | Ends with the disk                 | Ends with the disk                 | No limit that a school reaches                            |
| Familiarity | In use on the test site            | In use on the first school servers | Same protocol as MinIO                                    |

- **A.** For: nothing leaves the server. Against: MinIO publishes no new community images, and the files are lost with the machine.
- **B.** For: the least to look after. Against: the files are lost with the machine.
- **C.** For: small servers, and the files survive a lost machine. Against: a school depends on Cloudflare for its files, the token in the portal has to be guarded well, and without `media.key` the files cannot be opened.

## Trade-off analysis

**Isolation against cost** is decided for isolation. A small school then pays for a machine that it hardly uses. A 4 GB machine is the smallest that works. An idle server used about 1.3 GB in the rehearsal, half of it for the sign-in.

**Any provider against managed services.** Nothing depends on the provider of the machine, so the same script works everywhere. Files are the one exception, and any store with the S3 protocol or the server's own disk can take the place of R2. The price is that copies, disks and the machine itself are ours or the school's to look after.

**Differences from the plan.** The plan asks for client certificates between agent and portal. Signed requests with a key made on the server do the same without a certificate authority to run. The plan has separate roles for deploying and approving. The existing Owner and Manager roles cover it, with approval by another owner. The plan starts with 2 schools, and test servers now go before them.

**One machine.** Two places on one server make an update invisible, and do not help when the machine is lost. That needs a second machine and a managed database, for the first school that asks and pays for it.

## Consequences

Easier:

- An update of 100 schools is one approval, and one school can go back alone.
- Exam weeks and quiet hours are settings of a server.
- In the rehearsal the real app was updated and rolled back while pages were asked for all the time. More than 1,200 requests were made in each full run and none failed.

Harder:

- Each server needs its own address, and its copies have to go to another place.
- For the minutes of a setup, the portal holds the password or key of an empty machine. Change it afterwards, or paste the command instead.
- Database changes must follow the rule of adding first and removing later.
- `release.key` has to be kept safe. Whoever has it can put software on every server.

To look at again:

- Totals in the owner portal count only the schools in its own database.
- At about 100 servers: renting the machines by program, and a registry close to them.

## Action items

1. [x] Page, rules, agent, image and tests
2. [x] A server for each school from one form, with the apps that it chose
3. [ ] Copies to another place, and one full restore, before the first real school
4. [ ] Require two-step sign-in for owners
5. [ ] Run the GitHub build once, make the registry private, and keep `release.key` in a safe place
6. [ ] A message when an update pauses or a server goes silent
7. [ ] Rehearse on a real machine at two providers
8. [ ] Turn on R2, try a real bucket, and move the files of the live test site
9. [ ] Plan the move of the present live site, on a day that Shashank chooses
