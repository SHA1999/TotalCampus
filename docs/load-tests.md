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

## On a real server, 27 December 2026

Two temporary Google servers, each an e2-standard-2 with 2 processors and 8 GB of memory. One ran the database, the API and the worker. The other sent the visits. The API ran as one process with 10 database connections.

| Test                                    | First code         | After 097                    | After 098             |
| --------------------------------------- | ------------------ | ---------------------------- | --------------------- |
| Processor while nobody uses it          | 34%                | 13%                          | not measured          |
| Busiest minute                          | 3 schools too many | about half a school, too low | 1 school, 3 of 3 runs |
| Results, 95% within                     | 7,969 ms           | 193 ms                       | 140 ms                |
| Staff screens at the target, 95% within |                    | 11,116 ms                    | 3,645 ms              |
| Quiz at the target, 95% within          |                    | 3,753 ms                     | 3,697 ms              |
| Bus map, highest step within the limits | 100 a second       | 50 a second                  | 150 a second          |

- At 1.5 schools 3 of 5 runs passed, and at 2 schools none. The processor was full, two thirds of it by the database.
- The first runs started all staff visits in the same instant, so their number of schools is too low. The visits now start at different moments.
- With 099, one full school passed 3 of 3 runs with 35% to 39% of the processor, and 95% of reads took under 60 ms. Two schools failed both runs, at about 70% of the processor. In the second run almost all slow requests came in the first 10 seconds.
- At the load of 10 schools with 099, the bus map holds 250 requests a second and the phone's first screen 20 visits a second. A quiz takes 1.7 s and staff screens 3.2 s, both over the limits. At the load of one school all of these pass.
- **Four hours** at a third of a school: 293,970 requests, none failed. Memory stopped growing after the first half hour. Three visits did not start on time.
- **Sign-in:** 10 a second with a password took 104 ms, and 20 a second filled the processor. Through Keycloak, 5 a second took 377 ms and 10 a second took 4.4 s.

What the server runs found, and what changed:

1. **Plans made again and again.** A function in plain SQL is planned at each call, and so is each query of the worker. 097 and 099 keep the plans or ask one cheap question first.
2. **Rules that ran once for each row.** `marks_class()`, `teaches()` and `runs_section()` were asked for each row of a list. 098 and 101 read a list once instead, such as `campus.my_classes()`.
3. **A child's attendance** lay on about 180 pages of the disk, close to a second when none was in memory. 101 puts the status into the key, so it takes 6 pages.
4. **One screen's requests waited for each other** to renew the same session.
5. **Connections closed after 10 quiet seconds**, and the kept plans went with them. After a pause, 20 families arriving at once waited 413 ms in the middle instead of about 200 ms. Connections now stay open. Two schools were still slow at the start with this, see the next part.

On 2 of the processors of the shared computer, with all of these, 4 schools stay within the limits and 7 do not. Compare that only with other runs on the same computer.

## On a real server again, 28 December 2026

The same kind of servers, first with `work` at 026750f and then with 106. Each run is one minute at the busiest time, except one of two minutes with 3 schools. The limits are at the top of this page.

| Schools | Version             | Within the limits | 95% of reads within |
| ------- | ------------------- | ----------------- | ------------------- |
| 1       | 026750f             | 1 of 1 run        | 40 ms               |
| 2       | 026750f             | 1 of 11 runs      | 337 ms to 9.2 s     |
| 2       | 026750f, no worker  | 3 of 3 runs       | 46 to 89 ms         |
| 2       | with 106            | 1 of 5 runs       | 68 ms to 10.3 s     |
| 2       | with 106, no worker | 0 of 1 run        | 326 ms              |
| 3       | either              | 0 of 4 runs       | 2.0 to 10 s         |
| 4       | 026750f             | 0 of 1 run        | 21 s                |

- **One school fits** and uses 36% of the processor. **Two are borderline, and three do not fit.**
- **The server shares its processor with other customers of Google.** With 106, two schools passed in the one run where others took 1% of the time. In the four runs that failed they took 7% to 13%, and once Google also took memory back.
- **The worker** handled about 100 "Bus near" alerts in the first seconds, just as everyone opened the app. 106 keeps the plan that finds a bus's families, reads the alert settings once, and asks one question for all schools instead of visiting each one every second.
- The tests send their full load from the first second. A real morning builds up more slowly.

| Worker and its connections                 | Before 106 | With 106 |
| ------------------------------------------ | ---------- | -------- |
| Processor while nobody uses it             | 9.5%       | 3.5%     |
| Processor in the busiest minute            | 10.2%      | 3.2%     |
| Time in the database in the busiest minute | 11.4 s     | 3.6 s    |

At the load of 10 schools, a quiz takes 3.4 s, staff screens 6.6 s, paying 542 ms and files 1.3 s, all over the limits. No request failed and no receipt was made twice. 10 sign-ins a second with a password passed with the normal request limits, 95% within 518 ms.

## Web pages

Next.js compresses each script and style again for every first visit. On a server with 2 processors, the parent's page took 13 seconds when 10 new visitors arrived each second. Return visits took 60 ms, because the browser keeps the files.

`pnpm compress` compresses the files once after a build, and [static.caddy](../infra/caddy/static.caddy) lets Caddy send them. On the shared computer of the first tests, a first visit then took 14 ms in the middle instead of 117 ms at 15 visits a second, and downloaded 479 KB instead of 692 KB.

On a real server with 2 processors, through Caddy:

| First visits      | Before, in the middle | After, in the middle | After, 95% within |
| ----------------- | --------------------- | -------------------- | ----------------- |
| Sign-in, 10/s     | 387 ms                | 26 ms                | 81 ms             |
| Sign-in, 20/s     | not measured          | 16 ms                | 36 ms             |
| Parent home, 5/s  | 2.9 s                 | 96 ms                | 228 ms            |
| Parent home, 10/s | 12.9 s                | 106 ms               | 640 ms            |
| Parent home, 20/s | not measured          | 9.2 s                | 12.2 s            |

At 20 a second the files still arrive quickly. The data behind the page is what is slow.

## Not tested yet

Two schools on a server that does not share its processor or has 4 processors, real phones and real outside services.
