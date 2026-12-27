// Puts the dashboards and the email alerts of infra/monitoring into Grafana. Run it again after a change.
//   GRAFANA_URL=https://name.grafana.net GRAFANA_ADMIN_TOKEN=... ALERT_EMAIL=... pnpm monitoring:apply
// The token belongs to a service account with the role Admin. It is needed only here, never on the server.
import { readFileSync } from 'node:fs'
import { alerts } from '../infra/monitoring/alerts.mjs'

const url = process.env.GRAFANA_URL?.replace(/\/$/, '')
const token = process.env.GRAFANA_ADMIN_TOKEN
const email = process.env.ALERT_EMAIL
if (!url || !token || !/^[^\s@;,]+@[^\s@;,]+$/.test(email ?? '')) {
  console.error('Set GRAFANA_URL, GRAFANA_ADMIN_TOKEN and ALERT_EMAIL. See docs/monitoring.md.')
  process.exit(1)
}
async function api(method, path, body, fine = []) {
  const answer = await fetch(url + '/api/' + path, {
    method,
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
      // Lets people change the alerts in Grafana as well.
      'X-Disable-Provenance': 'true',
    },
    body: body && JSON.stringify(body),
  })
  if (!answer.ok && !fine.includes(answer.status))
    throw Error(`${method} ${path}: ${answer.status} ${(await answer.text()).slice(0, 300)}`)
  return answer.ok ? await answer.json().catch(() => ({})) : undefined
}
// Creates what is not there and replaces what is.
const put = async (path, id, body) =>
  (await api('GET', path + '/' + id, undefined, [404]))
    ? api('PUT', path + '/' + id, body)
    : api('POST', path, body)

const sources = await api('GET', 'datasources')
// Grafana Cloud also has sources for its own use, so its usual names go first.
const source = (type, usual) => {
  const found = sources.find((s) => s.uid === usual) ?? sources.find((s) => s.type === type)
  if (!found) throw Error('Grafana has no data source of the kind ' + type)
  return found.uid
}
const prom = source('prometheus', 'grafanacloud-prom')
const logs = source('loki', 'grafanacloud-logs')

const folder = 'campusweave'
if (!(await api('GET', 'folders/' + folder, undefined, [404])))
  await api('POST', 'folders', { uid: folder, title: 'CampusWeave' })
for (const name of ['schools', 'servers']) {
  const text = readFileSync(
    new URL(`../infra/monitoring/dashboards/${name}.json`, import.meta.url),
    'utf8',
  )
  const dashboard = JSON.parse(text.replaceAll('${PROM}', prom).replaceAll('${LOGS}', logs))
  await api('POST', 'dashboards/db', { dashboard, folderUid: folder, overwrite: true })
}

const contact = { uid: 'campus-email', name: 'CampusWeave email', type: 'email' }
const contacts = await api('GET', 'v1/provisioning/contact-points')
const contactBody = { ...contact, settings: { addresses: email, singleEmail: true } }
if (contacts.some((c) => c.uid === contact.uid))
  await api('PUT', 'v1/provisioning/contact-points/' + contact.uid, contactBody)
else await api('POST', 'v1/provisioning/contact-points', contactBody)

const night = 'campusweave-night'
await put('v1/provisioning/mute-timings', night, {
  name: night,
  time_intervals: [
    {
      location: 'Asia/Kolkata',
      times: [
        { start_time: '19:55', end_time: '24:00' },
        { start_time: '00:00', end_time: '00:45' },
      ],
    },
  ],
})

for (const rule of alerts) {
  const uid = rule.logs ? logs : prom
  await put('v1/provisioning/alert-rules', rule.uid, {
    uid: rule.uid,
    title: rule.title,
    folderUID: folder,
    ruleGroup: 'CampusWeave',
    orgID: 1,
    condition: 'limit',
    for: rule.for,
    // A server that is off sends no numbers. Only the rule about a silent server speaks then.
    noDataState: 'OK',
    execErrState: 'OK',
    annotations: { summary: rule.text },
    data: [
      {
        refId: 'ask',
        datasourceUid: uid,
        relativeTimeRange: { from: 3600, to: 0 },
        model: {
          refId: 'ask',
          expr: rule.ask,
          instant: true,
          range: false,
          ...(rule.logs ? { queryType: 'instant' } : {}),
        },
      },
      {
        refId: 'limit',
        datasourceUid: '__expr__',
        relativeTimeRange: { from: 0, to: 0 },
        model: {
          refId: 'limit',
          type: 'threshold',
          expression: 'ask',
          conditions: [
            {
              evaluator:
                rule.over === undefined
                  ? { type: 'lt', params: [rule.under] }
                  : { type: 'gt', params: [rule.over] },
            },
          ],
        },
      },
    ],
    // One email for one problem, with all schools or parts it touches, and a reminder after 12 hours.
    notification_settings: {
      receiver: contact.name,
      group_by: ['grafana_folder', 'alertname'],
      group_wait: '1m',
      group_interval: '30m',
      repeat_interval: '12h',
      ...(rule.quietAtNight ? { mute_time_intervals: [night] } : {}),
    },
  })
}
console.log(`Ready: ${url}/dashboards/f/${folder} and ${alerts.length} alerts to ${email}`)
