# Load tests

These tests show how many schools one server can carry, and what gives way first. They use [k6](https://k6.io) and made-up schools in a separate folder.

**Never run them against the live site.** The data script refuses a folder that ends in `demo` and any `TC_LIVE` but `0`. The tests refuse an address outside a private network, unless `LOAD_TARGET_IS_A_TEST_COPY=1` says that it is a test copy.

## Run them

You need Linux or macOS, Node 24, k6 2.4 or later, and a build (`pnpm build`). Docker is not needed, because the copy uses the built-in sign-in.

```sh
export TC_HOME=/tmp/campus-load TC_AUTH=local TC_LIVE=0
export TC_DB_PORT=56432 TC_API_PORT=4110 TC_ROUTE_SERVER=none TC_MAP_STYLE=plain
pnpm db:start && pnpm db:seed
node apps/api/dist/index.js &
node tests/load/data.mjs          # 10 schools with 1,000 students each, about 8 minutes
node apps/worker/dist/index.js &

pnpm test:load smoke              # every journey, a few times
pnpm test:load bus morning        # one after another
pnpm test:load morning -e SCALE=0.3 -e SECONDS=30
node tests/load/worker.mjs --schools 10
```

For a quick try, use `node tests/load/data.mjs --schools 1 --students 100 --days 10`. To start again, stop the database and use a new `TC_HOME`. `load.json` in that folder holds the sign-ins of the made-up people, so do not share it.

| Test                      | What it does                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------------ |
| `smoke`                   | Every journey below, a few times                                                                 |
| `bus`                     | Parents watch the live bus. Rises in steps to `MOST` requests a second                           |
| `home`                    | Families open the phone app. Rises in steps to `MOST` visits a second                            |
| `drivers`                 | 100 buses share where they are                                                                   |
| `quiz`                    | 33 students a second open and hand in a quiz                                                     |
| `results`                 | 50 families a second open a child's record                                                       |
| `register`                | Teachers mark the register                                                                       |
| `staff`                   | Teachers, counsellors and the office use the LMS, the CRM and the ERP                            |
| `pay`                     | 10 families a second pay a bill. Each payment is confirmed twice and must give one receipt       |
| `forms`                   | Families send the public admission form                                                          |
| `files`                   | `MOST` people play a video without a pause                                                       |
| `morning`                 | The busiest minute of 10 schools: 3,000 open bus maps, 100 buses, registers and offices together |
| `worker.mjs` (on its own) | Times one notice to every family, in the app and by email                                        |

`-e SECONDS=`, `-e MOST=`, `-e STEPS=`, `-e SCALE=` and `-e SCHOOLS=` change a run. `SCHOOLS=3` of `morning` is three schools at their busiest. `SCALE=0.3` is as many visits, spread thinly over ten schools, which is harder: fewer families share the answer about a bus.

## Limits

A run ends with an error when it breaks one of these:

- 95% of reads answer within 500 ms, and 95% of saves within 1 second.
- Fewer than 0.5% of requests fail, and none is refused because the server is busy.
- Every visit starts on time. Visits start at a fixed rate, however slow the answers are, as real people do.
- A payment never gives two receipts.

## First numbers, 26 December 2026

Everything ran on one shared computer with 4 processor cores: the tests, the API, the worker and the database. PostgreSQL had its default settings. The worker ran only during the busiest minute and the notices. So these numbers show what gives way first. They are **not** what a real server can carry.

| Test                                 | 95% within             | Result                        |
| ------------------------------------ | ---------------------- | ----------------------------- |
| Bus map, 250 requests a second       | 43 ms                  | Within the limits             |
| Bus map, rising to 400 a second      | 2.7 s                  | Over. The database was full   |
| Phone home, 16 visits a second       | 61 ms                  | Within the limits             |
| Quiz, 33 students a second           | 31 ms                  | Within the limits             |
| Paying, 10 a second                  | 27 ms                  | Within. No double receipts    |
| Register, results, drivers and forms | 100 ms or less         | Within the limits             |
| Staff screens                        | 301 ms                 | Within the limits             |
| 50 people playing a video            | 355 ms for other reads | Within the limits             |
| 200 people playing a video           | 1.6 s for other reads  | Over                          |
| Busiest minute, 3 schools            | 466 ms                 | Within the limits, only just  |
| Busiest minute, 4 schools            | 752 ms                 | Over                          |
| Notice in the app, 10,000 families   | 1.6 s                  | All delivered                 |
| Notice by email, 1,000 families      |                        | About 16 minutes (worked out) |
| Notice by email, 10,000 families     |                        | About 91 minutes (worked out) |

The email times are measured queue time plus half a second for each answer of an email service. No email was sent.

What gave way first:

1. **The live bus.** The database spent about 15 ms on each request, because `family_children()` ran four times and the whole track was put together again for every parent.
2. **Outside messages.** The worker sent one message at a time, at most five for a school in a round.
3. **The idle worker** kept 0.4 of a core busy with 10 schools. `queue_fee_reminders()` looked through the bills of each school every round.
4. **Video.** Each piece of a file checks twice who may open it, about 18 ms each time.

## After the first fixes, 27 December 2026

Migration `094_busy_hours.sql` and its code change the first three. Same computer, same data.

| Measure                                     | Before             | After                                |
| ------------------------------------------- | ------------------ | ------------------------------------ |
| Bus map, highest step within the limits     | 250 a second       | 600 a second, 95% within 6 ms        |
| Database time for one bus request           | 15 ms              | 1.5 ms                               |
| Schools in the busiest minute               | 3                  | 7 in 3 of 3 runs, 10 in 2 of 5 runs  |
| Database work of an idle worker, 10 schools | 0.4 of a core      | 0.2 of a core                        |
| 10,000 alerts by SMS, 10 schools            | 83 minutes or more | about 8 minutes                      |
| 10,000 alerts by email, 10 schools          | about 91 minutes   | about 20 minutes, the limit of Gmail |
| 1,000 alerts by email, 1 school             | about 16 minutes   | about 20 minutes, the limit of Gmail |

The message times after the fixes come from 15 to 25 seconds of sending to stand-in services that answer in half a second. The times before are worked out from the same half second.

One Gmail account may send [60 emails a minute](https://developers.google.com/workspace/gmail/api/reference/quota), so a school sends 50 alerts a minute and keeps the rest for other emails. Going faster than Google allows lost alerts: they went to **Review** and were not sent again. A school that must reach 1,000 families sooner needs phone alerts, SMS or a bulk email service.

When a function in PL/pgSQL serves every school, put `campus.school_ctx()` in a variable first. A plan is kept for the whole connection, and with the function in the query it fits only the first school that asked.

## Web pages

Next.js compresses each script and style again for every first visit. On a server with 2 processors, the parent's page took 13 seconds when 10 new visitors arrived each second. Return visits took 60 ms, because the browser keeps the files.

`pnpm compress` compresses the files once after a build, and [static.caddy](../infra/caddy/static.caddy) lets Caddy send them. On the shared computer of the first tests, a first visit then took 14 ms in the middle instead of 117 ms at 15 visits a second, and downloaded 479 KB instead of 692 KB.

## Not tested yet

Keycloak sign-in, object storage in MinIO or on OCI, the web pages of the Next.js apps, real phones, real outside services, and a run of several hours. The first three need servers with Docker.
