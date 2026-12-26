// The k6 load tests. `pnpm test:load <name>` picks one. See docs/load-tests.md.
import http from 'k6/http'
import { check } from 'k6'
import { api, limits, rising, seconds, steady } from './lib.ts'
import { startTrips, watchVideo } from './journeys.ts'
export {
  apply,
  markRegister,
  openHome,
  openRecord,
  payFees,
  runOffice,
  shareBus,
  takeQuiz,
  teach,
  watchBus,
  workLeads,
} from './journeys.ts'

const time = seconds(60)
const most = Number(__ENV.MOST || 0)
const parts = Number(__ENV.STEPS || 8)
// The busiest moments for 10 schools with 1,000 students each, in visits a second.
const morning = () => ({
  watch: steady('watchBus', 500, time),
  share: steady('shareBus', 20, time),
  register: steady('markRegister', 0.7, time),
  home: steady('openHome', 3, time),
  teach: steady('teach', 1, time),
  leads: steady('workLeads', 0.5, time),
  office: steady('runOffice', 0.5, time),
})
const tests: Record<string, () => object> = {
  // Every journey, a few times.
  smoke: () =>
    Object.fromEntries(
      ['watchBus', 'shareBus', 'openHome', 'openRecord', 'takeQuiz', 'markRegister', 'teach']
        .concat(['workLeads', 'runOffice', 'payFees', 'apply', 'video'])
        .map((x) => [x, steady(x, 0.5, seconds(20))]),
    ),
  // Rising until it breaks.
  bus: () => rising('watchBus', most || 400, parts, 10),
  home: () => rising('openHome', most || 40, parts, 10),
  // At the target.
  drivers: () => ({ share: steady('shareBus', 20, time) }),
  quiz: () => ({ quiz: steady('takeQuiz', 33, time) }),
  results: () => ({ record: steady('openRecord', 50, time) }),
  register: () => ({ register: steady('markRegister', 0.7, time) }),
  staff: () => ({
    teach: steady('teach', 5, time),
    leads: steady('workLeads', 3, time),
    office: steady('runOffice', 2, time),
  }),
  pay: () => ({ pay: steady('payFees', 10, seconds(20)) }),
  forms: () => ({ apply: steady('apply', 8, time) }),
  files: () => ({
    video: {
      executor: 'constant-vus',
      exec: 'video',
      vus: most || 50,
      duration: seconds(30) + 's',
    },
  }),
  morning,
}
const name = __ENV.TEST || 'smoke'
if (!tests[name]) throw new Error('Choose one of: ' + Object.keys(tests).join(', '))

const scenarios = tests[name]()
const steps = Object.keys(scenarios).filter((x) => x.startsWith('at_'))
export const options = {
  scenarios,
  thresholds: {
    ...limits,
    wrong_receipts: ['count<1'],
    ...Object.fromEntries(steps.map((x) => [`http_req_duration{scenario:${x}}`, ['p(95)<500']])),
  },
  summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max'],
  discardResponseBodies: false,
  setupTimeout: '120s',
}

export function setup() {
  if (['smoke', 'drivers', 'morning', 'bus'].includes(name)) startTrips()
}

// A player that asks for the next piece of a video as soon as it has the last one.
const paths: Record<number, string> = {}
export function video() {
  const path = (paths[__VU] ??= watchVideo())
  const from = Math.floor(Math.random() * 3) * 4 * 1024 * 1024
  const res = http.get(`${api}/${path}`, {
    ...{ headers: { Range: `bytes=${from}-` }, responseType: 'none', timeout: '30s' },
    tags: { name: 'learning/media/:ticket', kind: 'file' },
  })
  check(res, { 'answered well': (r) => r.status === 206 })
}

type Values = Record<string, number>
type Metrics = Record<string, { values: Values; thresholds?: Record<string, { ok: boolean }> }>
export function handleSummary({ metrics }: { metrics: Metrics }) {
  const of = (metric: string, value: string) => metrics[metric]?.values[value] ?? 0
  const ms = (metric: string, value: string) => Math.round(of(metric, value)) + ' ms'
  const broke = Object.entries(metrics).flatMap(([x, m]) =>
    Object.entries(m.thresholds ?? {}).flatMap(([rule, { ok }]) => (ok ? [] : [`${x} ${rule}`])),
  )
  const step = (x: string) => {
    const metric = `http_req_duration{scenario:${x}}`
    return `  ${x.slice(3).padStart(4)} visits a second: middle ${ms(metric, 'med')}, 95% within ${ms(metric, 'p(95)')}`
  }
  const lines = [
    `${name}: ${broke.length ? 'over the limits' : 'within the limits'}`,
    `  requests     ${of('http_reqs', 'count')}, ${of('http_reqs', 'rate').toFixed(0)} a second`,
    ...['read', 'save'].map(
      (kind) =>
        `  ${kind.padEnd(12)} middle ${ms(`http_req_duration{kind:${kind}}`, 'med')}, 95% within ${ms(`http_req_duration{kind:${kind}}`, 'p(95)')}`,
    ),
    `  all          middle ${ms('http_req_duration', 'med')}, 95% within ${ms('http_req_duration', 'p(95)')}`,
    `  not answered well ${(of('http_req_failed', 'rate') * 100).toFixed(2)}%, busy ${of('server_busy', 'count')}, not started ${of('dropped_iterations', 'count')}`,
    ...steps.map(step),
  ]
  return {
    stdout: lines.join('\n') + '\n',
    [__ENV.TC_HOME + '/load-result.json']: JSON.stringify(metrics, null, 1),
  }
}
