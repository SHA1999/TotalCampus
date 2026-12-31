# ADR-0001: How CampusWeave is installed and updated for each school

**Status:** Proposed. Built and tried on made-up servers. Not used for a real school
**Date:** 31 December 2026
**Deciders:** Shashank

## Context

CampusWeave is to be sold to many schools. Today one server holds every school, and an update means a build on that server and under a minute offline for everybody. The [fleet plan](../fleet-plan.md) and its lab show the goal: one place where the company sees each school's server, installs a new version and takes it back.

What decides the design:

- One server with 2 processors and 8 GB carried one school of 1,000 students in the [load tests](../load-tests.md), and not reliably two.
- Schools hold records of children. A mistake or a break-in at one school should not reach another.
- A very small team runs this. Fewer moving parts matter more than the last bit of availability.
- An update must not close a school, and there must be a way back that loses nothing.
- The owner portal already has the team, roles, schools and activity.

## Decision

1. **One portal.** Deployments is a page of the owner portal. The lab's Python console stays a lab.
2. **A server is the unit.** Each has its own database, app and worker, and can hold one large school or several small ones.
3. **Servers ask, the portal never calls.** An agent on each server calls the portal over HTTPS, and installs only a release signed with a key that the portal does not have.
4. **One image for everybody**, named by its digest, with two places on each server and an exchange of traffic between them.
5. **Groups with a stop.** Test servers, then 2, 8, 20 and the rest. A failure pauses everything after it.
6. **Way back by rule.** Database changes only add. Each release says the oldest database change that it and its predecessors accept, and a rollback never restores a database.

## Options considered

### Where schools run

| Dimension          | A: all schools on one server                 | B: a server for each school       | C: large schools alone, small ones together |
| ------------------ | -------------------------------------------- | --------------------------------- | ------------------------------------------- |
| Complexity         | Low                                          | Medium                            | Medium                                      |
| Cost               | Lowest, until the server is full             | About $59 a month for each school | About $59 a month, shared by small schools  |
| Scalability        | Ends at 1 or 2 schools of 1,000 on this size | Grows by adding servers           | Grows by adding servers                     |
| One school's fault | Reaches everybody                            | Stays there                       | Reaches the schools that share              |
| Familiarity        | As today                                     | New: agent, image                 | New: agent, image                           |

The price is an `e2-standard-2` in Mumbai at list price in December 2026, from [a public price list](https://gcloud-compute.com/e2-standard-2.html), without disk, traffic, copies or tax. A one-year commitment brings it to about $37.

- **A.** For: nothing new to run. Against: one update, one fault and one limit for everybody.
- **B.** For: clear limits, its own update time, easy to hand over or delete. Against: a small school pays for a machine that it hardly uses.
- **C, chosen.** For: the software is the same for both, so it can be decided school by school. Against: schools that share also share an update time and a fault.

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

## Trade-off analysis

**Isolation against cost** is the one open question, and it can be answered for each school. The recommendation is a server of its own for a school of about 500 students or more, and a shared one below that. The number is a judgement: the load test measured 1,000 on this size of server, not mixtures of small schools.

**Differences from the plan.** The plan asks for client certificates between agent and portal. Signed requests with a key made on the server do the same without a certificate authority to run. The plan has separate roles for deploying and approving. The existing Owner and Manager roles cover it, with approval by another owner. The plan starts with 2 schools, and test servers now go before them.

**One machine.** Two places on one server make an update invisible, and do not help when the machine is lost. That needs a second machine and a managed database, for the first school that asks and pays for it.

## Consequences

Easier:

- An update of 100 schools is one approval, and one school can go back alone.
- Exam weeks and quiet hours are settings of a server.
- In the rehearsal the real app was updated and rolled back while pages were asked for all the time. More than 1,200 requests were made in each full run and none failed.

Harder:

- Each server needs its own address, sign-in (Keycloak), file storage and copies.
- Database changes must follow the rule of adding first and removing later.
- `release.key` has to be kept safe. Whoever has it can put software on every server.

To look at again:

- Totals in the owner portal count only the schools in its own database.
- At about 100 servers: creating servers by program, and a registry close to them.

## Action items

1. [x] Page, rules, agent, image and tests
2. [ ] Decide which schools get their own server
3. [ ] Copies to another place, and one full restore, before the first real school
4. [ ] Require two-step sign-in for owners
5. [ ] A private image registry, and `release.key` in a safe place
6. [ ] A message when an update pauses or a server goes silent
7. [ ] Rehearse with Keycloak and object storage on a real test server
8. [ ] Plan the move of the present live site, on a day that Shashank chooses
