// What people do, one function for each visit. The tests mix them.
import exec from 'k6/execution'
import { check } from 'k6'
import { Counter } from 'k6/metrics'
import {
  days,
  drivers,
  get,
  parents,
  pick,
  post,
  riders,
  schools,
  screen,
  students,
  teachers,
} from './lib.ts'

// Each run begins with other people, because a quiz or a bill can be finished only once.
const from = Number(__ENV.FROM || 0)
export const uuid = () =>
  'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () =>
    Math.floor(Math.random() * 16).toString(16),
  )
const json = (res: { json: () => unknown }) => res.json() as any

// A map that is open asks every 6 seconds. Each start of this is one of those requests.
export const watchBus = () => void get('portal/buses', pick(riders).token)

export const startTrips = () => {
  for (const x of drivers)
    post('driver/trips', x.token, { id: uuid(), routeId: x.route, direction: 'Pickup' })
}
// The drivers of this run, in turn, each a little further along the road.
const trips: Record<string, string> = {}
export function shareBus() {
  const n = exec.scenario.iterationInTest
  const x = drivers[n % drivers.length]
  trips[x.token] ??= json(get('driver/buses', x.token)).buses.find((b: any) => b.trip)?.trip.id
  if (!trips[x.token]) return
  const along = (Math.floor(n / drivers.length) * 0.01) % (x.path.length - 1.01)
  const [a, b] = [x.path[Math.floor(along)], x.path[Math.floor(along) + 1]]
  const at = (from: number, to: number) => from + (to - from) * (along % 1)
  const place = { lat: at(a.lat, b.lat), lng: at(a.lng, b.lng), heading: 90 }
  post(`driver/trips/${trips[x.token]}/position`, x.token, place, 'driver/trips/:id/position')
}

// The phone app's first screen, for a parent.
export function openHome() {
  const x = pick(parents)
  get('portal', x.token)
  screen(x.token, [
    ['portal/today'],
    ['portal/notifications'],
    ['messages'],
    ['portal/bills'],
    ['portal/buses'],
    ['learning/students/' + x.student, 'learning/students/:id'],
  ])
}
// Results, marks and attendance of one child.
export function openRecord() {
  const x = pick(parents)
  get('portal/students/' + x.student, x.token, 'portal/students/:id')
}

export function takeQuiz() {
  const x = students[(from + exec.scenario.iterationInTest) % students.length]
  const base = 'learning/students/' + x.student
  const work = `${base}/work/${x.quiz}`
  screen(x.token, [['portal'], [base, 'learning/students/:id']])
  get(`${base}/subjects/${x.maths}`, x.token, 'learning/students/:id/subjects/:id')
  const task = json(get(work, x.token, 'learning/students/:id/work/:id'))
  if (!task || task.submission) return
  const answers = Array.from({ length: 10 }, () => Math.floor(Math.random() * 3))
  post(work, x.token, { body: '', link: '', answers, version: 0 }, 'learning/students/:id/work/:id')
}

export function markRegister() {
  const x = teachers[exec.scenario.iterationInTest % teachers.length]
  const day = days[1]
  get('workspace', x.token)
  get('erp/attendance?day=' + day, x.token, 'erp/attendance')
  const page = json(
    get(`erp/attendance/${x.section}?day=${day}`, x.token, 'erp/attendance/:section'),
  )
  if (!page?.students) return
  const marks = page.students.map((s: any) => ({
    ...{ enrolmentId: s.enrolmentId, status: Math.random() < 0.05 ? 'Absent' : 'Present' },
  }))
  post(
    `erp/attendance/${x.section}/${day}`,
    x.token,
    { version: page.version, marks },
    'erp/attendance/:section/:day',
  )
}
export function teach() {
  const x = pick(teachers)
  screen(x.token, [['workspace'], ['learning/teaching']])
}
export function workLeads() {
  const token = pick(pick(schools).counsellors)
  screen(token, [['workspace'], ['leads'], ['leads/summary'], ['crm/unread']])
  get('crm/records?view=inbox', token, 'crm/records')
}
export function runOffice() {
  const { admin } = pick(schools)
  screen(admin, [['workspace'], ['students'], ['students/summary']])
  get('erp/billing?status=Open', admin, 'erp/billing')
}

export const oneReceipt = new Counter('wrong_receipts')
// A parent pays one bill. The proof of payment arrives several times, as it does from a real provider.
export function payFees() {
  const x = parents[(from + exec.scenario.iterationInTest) % parents.length]
  const bill = () => json(get('portal/bills', x.token))?.[0]?.bills
  const open = bill()?.find((b: any) => b.outstanding > 0)
  if (!open) return
  const order = json(post('portal/payments', x.token, { requestId: uuid(), bills: [open.id] }))
  if (!order?.id) return
  const path = 'portal/payments/' + order.id
  const proof = json(
    post(path + '/sandbox', x.token, { outcome: 'success' }, 'portal/payments/:id/sandbox'),
  )
  for (let i = 0; i < 3; i++) post(path + '/confirm', x.token, proof, 'portal/payments/:id/confirm')
  const after = bill()?.find((b: any) => b.id === open.id)
  const right = check(after, {
    'one payment, one receipt': (b) => b?.payments.length === 1 && b.outstanding === 0,
  })
  if (!right) oneReceipt.add(1)
}

// Each family has its own address on the internet.
const address = () => '100.' + [0, 0, 0].map(() => 1 + Math.floor(Math.random() * 250)).join('.')
export function apply() {
  const { id } = pick(schools)
  get('public/admissions/' + id, '', 'public/admissions/:school')
  const form = {
    ...{
      id: uuid(),
      student: 'New Child',
      birthDate: '2020-06-15',
      grade: 1,
      guardian: 'New Parent',
    },
    ...{
      relationship: 'Father',
      phone: '9' + String(Math.floor(Math.random() * 1e9)).padStart(9, '0'),
    },
    ...{
      email: '',
      address: '',
      previousSchool: '',
      previousAdmission: '',
      documents: [],
      note: '',
    },
  }
  post('public/admissions/' + id, '', form, 'public/admissions/:school', address())
}
export function watchVideo() {
  const { video, students } = pick(schools)
  const { token } = students[Math.floor(Math.random() * 20) * 40]
  const { path } = json(get('learning/files/' + video, token, 'learning/files/:id'))
  return path as string
}
