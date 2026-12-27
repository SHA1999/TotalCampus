// Shared by the k6 load tests. See docs/load-tests.md.
import http from 'k6/http'
import { check } from 'k6'
import { SharedArray } from 'k6/data'
import { Counter } from 'k6/metrics'

type Place = { lat: number; lng: number }
export type School = {
  id: string
  admin: string
  video: string
  maths: string
  teachers: { token: string; section: string }[]
  accounts: string[]
  counsellors: string[]
  parents: { token: string; student: string; rides: boolean }[]
  students: { token: string; student: string; quiz: string }[]
  drivers: { token: string; route: string; path: Place[] }[]
}
const some = Number(__ENV.SCHOOLS || 10)
// Made by data.mjs. One copy in memory is shared by all virtual users.
const file = __ENV.TC_HOME + '/load.json'
// SCHOOLS=1 sends all visits to one school, as crowded as in real life. SCALE=0.1 alone spreads them over ten.
const load = () => (JSON.parse(open(file)).schools as School[]).slice(0, some)
export const schools = new SharedArray('schools', load) as School[]
export const days = new SharedArray('days', () => {
  const { today, workday } = JSON.parse(open(file))
  return [today, workday]
}) as string[]
const everyone = <T>(name: string, list: (s: School) => T[]) =>
  new SharedArray(name, () =>
    load().flatMap((s) => list(s).map((x) => ({ ...x, school: s.id, maths: s.maths }))),
  ) as (T & { school: string; maths: string })[]
export const parents = everyone('parents', (s) => s.parents)
export const riders = everyone('riders', (s) => s.parents.filter((x) => x.rides))
export const students = everyone('students', (s) => s.students)
export const teachers = everyone('teachers', (s) => s.teachers)
export const drivers = everyone('drivers', (s) => s.drivers)

export const api = __ENV.API || 'http://127.0.0.1:4110'
if (
  !/^http:\/\/(127\.0\.0\.1|localhost|10\.|192\.168\.)/.test(api) &&
  __ENV.LOAD_TARGET_IS_A_TEST_COPY !== '1'
)
  throw new Error('This address is not on a private network. Never load test a live site.')
export const scale = Number(__ENV.SCALE || some / 10)
export const seconds = (usual: number) => Number(__ENV.SECONDS || usual)
export const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)]

// Answers of 500 and above, and requests with no answer. "Busy" is a 503.
export const broken = new Counter('server_errors')
export const busy = new Counter('server_busy')
const seen = (res: http.RefinedResponse<'text' | 'none'>, name: string) => {
  if (res.status === 0 || res.status >= 500) broken.add(1, { name })
  if (res.status === 503) busy.add(1, { name })
  check(res, { 'answered well': (r) => r.status >= 200 && r.status < 300 })
  return res
}
const headers = (token?: string, sender?: string) => ({
  'Content-Type': 'application/json',
  ...(token ? { Authorization: 'Bearer ' + token } : {}),
  ...(sender ? { 'X-Forwarded-For': sender } : {}),
})
// `name` groups addresses that differ only by an ID.
export const get = (path: string, token: string, name = path) =>
  seen(
    http.get(`${api}/${path}`, {
      headers: headers(token),
      tags: { name, kind: 'read' },
      timeout: '30s',
    }),
    name,
  )
export const post = (path: string, token: string, body: unknown, name = path, sender?: string) =>
  seen(
    http.post(`${api}/${path}`, JSON.stringify(body), {
      ...{ headers: headers(token, sender), tags: { name, kind: 'save' }, timeout: '30s' },
    }),
    name,
  )
// Several requests at once, as a screen sends them.
export const screen = (token: string, list: [path: string, name?: string][]) =>
  http
    .batch(
      list.map(([path, name]) => ({
        ...{ method: 'GET', url: `${api}/${path}` },
        params: {
          headers: headers(token),
          tags: { name: name ?? path, kind: 'read' },
          timeout: '30s',
        },
      })),
    )
    .forEach((res, i) => seen(res as http.RefinedResponse<'text'>, list[i][1] ?? list[i][0]))

// The limits of docs/load-tests.md. A run that breaks one ends with an error.
export const limits = {
  'http_req_duration{kind:read}': ['p(95)<500'],
  'http_req_duration{kind:save}': ['p(95)<1000'],
  http_req_failed: ['rate<0.005'],
  server_busy: ['count<1'],
  dropped_iterations: ['count<1'],
}
// New visits start at this rate, however slow the answers are. Each kind of visit starts at its own
// moment. Otherwise rare visits all come in the same instant, which people do not do.
let kinds = 0
export const steady = (exec: string, rate: number, time: number, extra = {}) => ({
  ...{ executor: 'constant-arrival-rate', exec, duration: time + 's', rate: 1 },
  ...{ timeUnit: Math.round(1e6 / (rate * scale)) + 'us' },
  ...{ startTime: Math.round((((kinds++ * 0.618) % 1) * 1e3) / (rate * scale)) + 'ms' },
  ...{
    preAllocatedVUs: Math.max(5, Math.ceil(rate * scale)),
    maxVUs: Math.max(50, Math.ceil(rate * scale * 10)),
  },
  ...extra,
})
// Rises in equal steps up to `to` a second. Each step is measured on its own.
export const rising = (exec: string, to: number, steps: number, time: number) =>
  Object.fromEntries(
    Array.from({ length: steps }, (_, i) => {
      const rate = Math.round((to * (i + 1)) / steps)
      const startTime = i * (time + 2) + 's'
      return ['at_' + rate, steady(exec, rate, time, { startTime, gracefulStop: '2s' })]
    }),
  )
