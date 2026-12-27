import { createServer } from 'node:http'
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from 'prom-client'
import { log } from './index'

// Numbers for the dashboards. The free plan of Grafana Cloud counts every combination of labels, so a
// label may name a school, never a person, bus, record or address.
const registry = new Registry()
const registers = [registry]

const requests = new Counter({
  name: 'campus_requests_total',
  help: 'Requests to the API by school. refused is 4xx and failed is 5xx.',
  labelNames: ['school', 'outcome'] as const,
  registers,
})
const slow = new Counter({
  name: 'campus_slow_requests_total',
  help: 'Requests that took longer than a second',
  labelNames: ['school'] as const,
  registers,
})
const seconds = new Histogram({
  name: 'campus_request_seconds',
  help: 'Time to answer a request by part of the API',
  labelNames: ['area'] as const,
  buckets: [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers,
})
export type Answered = {
  school?: string
  area: string
  status: number
  ms: number
  slow: boolean
}
// Every count of a school starts at 0. A count that first appears as 12 would look like no change, and
// the alert about failed requests would miss it.
const known = new Set<string>()
function know(school: string) {
  if (known.has(school)) return
  known.add(school)
  for (const outcome of ['ok', 'refused', 'failed']) requests.inc({ school, outcome }, 0)
  slow.inc({ school }, 0)
}
know('none')
export function answered(one: Answered) {
  const school = one.school ?? 'none'
  know(school)
  const outcome = one.status >= 500 ? 'failed' : one.status >= 400 ? 'refused' : 'ok'
  requests.inc({ school, outcome })
  seconds.observe({ area: one.area }, one.ms / 1000)
  if (one.slow) slow.inc({ school })
}

const rounds = new Gauge({
  name: 'campus_worker_round_timestamp_seconds',
  help: 'When a loop of the worker last finished its work without a fault',
  labelNames: ['loop'] as const,
  registers,
})
const faults = new Counter({
  name: 'campus_worker_faults_total',
  help: 'Rounds of a worker loop that failed',
  labelNames: ['loop'] as const,
  registers,
})
export const roundDone = (loop: string) => rounds.set({ loop }, Date.now() / 1000)
export const roundFailed = (loop: string) => faults.inc({ loop })

const gauge = <L extends string>(name: string, help: string, ...more: L[]) =>
  new Gauge({ name, help, labelNames: ['school', ...more], registers })
const perSchool = {
  staffActive: gauge('campus_active_staff', 'Staff seen in the last 15 minutes'),
  familiesActive: gauge('campus_active_families', 'Students and parents seen in 15 minutes'),
  lastUsed: gauge('campus_last_used_timestamp_seconds', 'When anyone last used the school'),
  messagesWaiting: gauge('campus_messages_waiting', 'Messages that are due and not sent yet'),
  oldestWaiting: gauge('campus_messages_oldest_seconds', 'How long the oldest one has waited'),
  messagesFailed: gauge('campus_messages_failed', 'Messages of the last 24 hours that failed'),
  stepsWaiting: gauge('campus_admission_steps_waiting', 'Admission steps that are due'),
  casesStuck: gauge('campus_admission_cases_stuck', 'Admission cases stopped by a failed step'),
}
export type SchoolNumbers = { school: string } & Record<keyof typeof perSchool, number | null>
const counted = new Gauge({
  name: 'campus_schools_counted_timestamp_seconds',
  help: 'When the numbers of the schools were last worked out',
  registers,
})
export function schoolNumbers(rows: SchoolNumbers[]) {
  for (const [name, one] of Object.entries(perSchool)) {
    // A school that is gone must not keep its last number.
    one.reset()
    for (const row of rows) {
      const value = row[name as keyof typeof perSchool]
      if (value !== null) one.set({ school: row.school }, value)
    }
  }
  counted.set(Date.now() / 1000)
}

const single = (name: string, help: string) => new Gauge({ name, help, registers })
const database = {
  connections: single('campus_database_connections', 'Open connections to the school database'),
  mostConnections: single('campus_database_connections_limit', 'The most that it accepts'),
  bytes: single('campus_database_bytes', 'Size of the school database'),
}
export type DatabaseNumbers = Record<keyof typeof database, number>
export function databaseNumbers(row: DatabaseNumbers) {
  for (const name of Object.keys(database) as (keyof typeof database)[])
    database[name].set(row[name])
}

export const metricsText = () => registry.metrics()

// Off unless a port is set. It always stays on this computer: the collector next to it reads it, and the
// address of the API is open to the internet.
export function serveMetrics(port: string | undefined) {
  const number = Number(port)
  if (!Number.isInteger(number) || number < 1 || number > 65535) return
  collectDefaultMetrics({ register: registry })
  const server = createServer((req, res) => {
    if (req.method !== 'GET' || req.url !== '/metrics') return void res.writeHead(404).end()
    metricsText().then(
      (text) => res.writeHead(200, { 'Content-Type': registry.contentType }).end(text),
      () => res.writeHead(500).end(),
    )
  })
  // Numbers are worth less than the app, so a taken port only leaves a line in the log.
  server.on('error', (err) => log.error('Metrics are not served', { err }))
  server.listen(number, '127.0.0.1')
  server.unref()
  return server
}
