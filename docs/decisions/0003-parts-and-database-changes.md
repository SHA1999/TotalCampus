# ADR-0003: What is stored when something changes, and how a database change is deployed

**Status:** Proposed. Built and tried on made-up servers and in the GitHub registry. Not used for a real school
**Date:** 1 January 2027
**Deciders:** Shashank

## Context

CampusWeave has seven web apps, an API, a worker and a database with about 100 changes so far. Until now one image with everything was built by hand for each release. Nothing was stored on a push, but each release built and stored all apps again. A server kept one release to go back to and never deleted an old image. Shashank asked for three things: an image is stored only for an app that changed, five earlier versions stay for a rollback, and database changes are stored and deployed like an artifact, as with Liquibase on Aurora.

What decides the design:

- The apps share code. In the last 60 commits, 15 touched no app at all, and a commit touched 5.6 of 15 parts on average.
- The apps of a school must fit together. An ERP from Monday and an API from Friday were never tested together.
- Each school has its own server with 4 to 8 GB, and a very small team runs them all.
- A rollback must not lose what a school entered since.

## Decision

1. **Each app is a part with its own tag**, named by a hash of what it is made from. A push builds and stores only names that the registry does not have.
2. **A release is joined from the parts**, in the registry, without a build. Out of the same parts come a school image without the owner portal and a company image with it, under one version and one signature. A server installs one signed digest.
3. **Five earlier releases stay on each server, six releases in the registry.** An owner chooses which one to open again. The rest is deleted.
4. **Database changes are a part as well** and travel in the same signed release. We keep our own runner and give it what was missing from Liquibase: a list of what is pending, a record of when and by which release, and a check that refuses edits.

## Options considered

### How apps are stored

| Dimension                    | A: one image, built whole (before) | B: an image and a container for each app | C: parts joined to one release, chosen |
| ---------------------------- | ---------------------------------- | ---------------------------------------- | -------------------------------------- |
| Stored when only CRM changes | Everything that Docker rebuilt     | The CRM image                            | The part `crm`, 3 MB                   |
| Versions to keep in step     | One                                | Ten for each school                      | One                                    |
| Rollback                     | One digest                         | Ten, in the right combination            | One digest                             |
| On the server                | 2 app containers during an update  | Up to 18                                 | 2, as before                           |
| Work to change               | None                               | Agent, network, checks, portal           | The build                              |

- **B** is right when separate teams release apps at separate times, or an app needs more machines than the others. Neither is so here. The parts are images already, so this way stays open.
- **C** needs about 150 lines of our own that speak to the registry. Docker's own commands do not join images without a build.

### How a part is known to have changed

- **Paths in the workflow.** For: short. Against: forgets that a change in `packages/ui` changes every web app, or needs a list by hand.
- **Turborepo's hash.** For: knows each library by app. Against: needs an install first, and a new version of Turborepo changes every name.
- **Our own hash of the Git objects, chosen.** For: under two seconds, no install, the same on every computer. Against: one new library counts for every app.

### How database changes are deployed

| Dimension            | A: our runner, chosen        | B: Liquibase                                                                                 | C: Flyway                                                        |
| -------------------- | ---------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| On each server       | Nothing new                  | Java and the program                                                                         | Java and the program                                             |
| Licence              | Ours                         | [FSL since version 5](https://www.liquibase.com/blog/liquibase-community-for-the-future-fsl) | [Apache 2.0](https://www.bytebase.com/blog/flyway-vs-liquibase/) |
| Files we have        | Stay                         | Need a changelog and a one-time sync on every database                                       | Need other names or settings, and a baseline on every database   |
| All or nothing       | For the whole release        | For each changeset                                                                           | For each file, or as a group                                     |
| Undo                 | Earlier app, or a new change | SQL that we write, automatic when paid                                                       | Paid                                                             |
| Familiar to Shashank | The same ideas               | Yes                                                                                          | Partly                                                           |

- **B** is a good choice with several kinds of database or a team of database administrators. Here it would do what 200 lines do now.
- An undo that drops a column also drops what the school entered in it. So no tool's undo would be used on a school in use.

## Trade-offs

- All apps of a release start together, although one changed. People do not notice, because it happens beside the open release. It costs memory for some minutes.
- One signature covers everything, so a change of the database alone is still a release with an approval. That is slower than running a file, and it is the point.
- Six releases in the registry are few if there are many small releases. The number is one word in `tools/parts.mjs`.
- To go back five releases, database changes must be kept compatible for five releases. Otherwise the form offers fewer.

## What follows

- Easier: on GitHub the first run stored all 15 parts in 8 minutes. The next, with a change in the owner portal only, stored one part in a minute and a half. A release was then joined in 23 seconds instead of more than 5 minutes. A server that has the release before fetches about 3 MB instead of 272.
- Harder: removing a column takes two releases, some time apart.
- To look at again: containers for each app when teams or load ask for it. A hash for each app's own libraries when `modules` changes often. An automatic test of the last release on the newest database, before the first real school.
