# Logs, numbers and alerts

A CampusWeave server sends its logs and numbers to [Grafana Cloud](https://grafana.com/products/cloud/), where two dashboards show them and seven alerts send an email. CampusWeave works the same without it.

```mermaid
flowchart LR
  subgraph Server
    A["API, worker and web apps"] --> J["Journal of the server"]
    K["Keycloak, MinIO, PostgreSQL"] --> J
    J --> C["Collector (Grafana Alloy)"]
    N["Numbers of the API and the worker"] --> C
    H["Processor, memory, disk, services"] --> C
  end
  C -->|"logs"| L["Loki"]
  C -->|"numbers"| P["Prometheus"]
  L --> G["Dashboards and alerts"]
  P --> G
  G --> E["Email"]
```

## What may leave the server

**No name, phone number, email address, password, code or message text.** These rules keep it so:

1. `packages/monitoring` writes only the facts listed in its type `Facts`. An unknown field is dropped.
2. An address is written as its pattern, such as `/leads/:id`, never as it was asked for.
3. An error is written as its class, its code and the lines of our code it came from. Its message can repeat what a person typed, so it is left out.
4. The collector passes a line of our programs only in this format. From Keycloak, MinIO and PostgreSQL it sends the kind of event and nothing else. Then it hides anything that looks like an email address, a mobile number or a key.
5. A number has a school as its label, never a person, a bus or a record. A school is counted only after its sign-in was checked, so nobody can invent schools.

The whole text of an error stays on the server: `journalctl -u campus-api`.

## Write a line

```ts
import { log } from '@campus/monitoring'
log.error('Payment provider failed', { err, school, provider: 'Razorpay' })
```

The first text is the same every time, so that Grafana can count it. Put what differs into the facts. To add a fact, add it to `Facts` and to the list below it, and make sure that it can never hold a personal detail. Use this instead of `console.error`.

```json
{
  "time": "…",
  "level": "error",
  "service": "api",
  "event": "Database operation failed",
  "error": "Error",
  "code": "23505",
  "at": ["apps/api/dist/session.js:120"],
  "request": "4a78…",
  "school": "maple"
}
```

Every request has its own number. All lines of the request carry it, and the browser gets it as `X-Request-Id`. Work that the worker does later has no request number.

A request that takes over a second is slow. Writing with AI and playing a video are not counted as slow. Requests that every open bus map repeats leave a line only when they fail or are slow. They are still counted.

## Dashboards

**Schools** has one row for each school: people active in the last 15 minutes, last use, requests, failures, slow requests, messages waiting and not sent, and admission cases that stopped. Below are the same over time, failed sign-ins and the problems of the chosen schools.

**Servers** shows for each server the processor, memory, disk and network, whether each part answers, how fast the API is, the database, the worker and the latest errors. Each line and number carries the name of its server, so a second server appears by itself.

The numbers of a school come from `campus.school_numbers()` in migration 095. Only the worker may call it, and it returns totals and times.

## Alerts

| Email                                     | When                                                                                                                     |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| CampusWeave does not answer               | A part or the public address has not answered for 3 minutes                                                              |
| A server went silent                      | It sent numbers in the last half hour and stopped. Not between 19:55 and 00:45, when the test server switches itself off |
| Many requests fail                        | More than 10 in 10 minutes                                                                                               |
| Messages to families are stuck            | The oldest has waited over 45 minutes. A thousand emails through one Gmail account take 20                               |
| The background worker has stopped working | One of its loops has not finished for 30 minutes                                                                         |
| The disk is nearly full                   | Less than 10% is free                                                                                                    |
| Many failed sign-ins                      | More than 20 in 10 minutes at one school                                                                                 |

One problem sends one email, and another after 12 hours if it lasts. Switching the server off by hand in the daytime sends one email.

The public address is tried from the server itself. If only the way from outside is broken, such as the firewall or the name of the site, no alert comes. An outside check, such as Synthetic Monitoring in Grafana Cloud, would notice that.

## Set it up

You need a free Grafana Cloud account. Never put its keys in a chat or in Git.

1. In Grafana Cloud open **your stack → Details**. Note the address and the user number of Loki and of Prometheus. Make an **access policy token** with `logs:write` and `metrics:write` only.
2. On the server copy `infra/monitoring/monitoring.env.example` to `/etc/campusweave/monitoring.env` and fill it in.
3. Add this to `/etc/campusweave/app.env`:

   ```
   TC_API_METRICS_PORT=9464
   TC_WORKER_METRICS_PORT=9465
   TC_DB_SYSLOG=1
   ```

   The first two serve the numbers on this computer only. The last one sends the messages of PostgreSQL to the journal, without the details that repeat what was saved.

4. As root run `sh infra/monitoring/setup.sh`. It limits the journal to 500 MB, installs the collector and starts it with at most 400 MB of memory.
5. While the site may be down, restart Docker, make the containers again with `docker compose … up -d --force-recreate`, and restart the database, the API and the worker. Docker then writes to the journal, not to files without a limit.
6. In Grafana make a **service account** with the role Admin and a token for it. On your own computer run:

   ```
   GRAFANA_URL=https://name.grafana.net GRAFANA_ADMIN_TOKEN=… ALERT_EMAIL=… pnpm monitoring:apply
   ```

   Run it again after a change to a dashboard or an alert. Delete the token afterwards.

Check with `systemctl status alloy`. The dashboards fill after two or three minutes.

## When Grafana cannot be reached

CampusWeave never talks to Grafana, so nothing slows down. The collector stops reading, the journal keeps the lines, and they follow when Grafana answers again, up to about eight hours later. Restarting the collector during such an outage loses the lines it had read but not sent, about a thousand; they stay in the journal on the server. If the collector itself fails, only the dashboards stop.

## The free plan

In December 2026 the [free plan](https://grafana.com/pricing/) held 10,000 series, 50 GB of logs a month and three users, and kept everything for 14 days. A school uses about 15 series and a server about 200.

## Not done yet

- Following one request through the API, the database and the worker (Tempo).
- Checking the site from outside.
- Lines of the front server, Caddy.

## Tests

[monitoring.test.mjs](../tests/monitoring.test.mjs) covers what a line may hold and what is counted, and [monitoring-checks.mjs](../tests/monitoring-checks.mjs) covers the numbers of the schools.
