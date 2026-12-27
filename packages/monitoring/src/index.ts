import { AsyncLocalStorage } from 'node:async_hooks'

// One line of JSON for each thing worth knowing. Lines leave this server, so they never carry a name,
// phone number, email address, password, code or message text. Only the facts below are written, and
// text in them is cleaned as well. See docs/monitoring.md.
export type Facts = {
  // The number that joins all lines of one request.
  request?: string
  school?: string
  method?: string
  // The pattern of an address, such as /leads/:id. Never the address itself, which can hold details.
  route?: string
  status?: number
  ms?: number
  // A kind of failure in one or two words, never what a person typed or a service answered.
  reason?: string
  code?: string
  provider?: string
  // Which of the worker's loops.
  loop?: string
  count?: number
  // Only its class, its code and the lines of our code it came from are kept. Its message is not.
  err?: unknown
}
export type Level = 'info' | 'warn' | 'error'

const written = [
  'request',
  'school',
  'method',
  'route',
  'status',
  'ms',
  'reason',
  'code',
  'provider',
  'loop',
  'count',
] as const

const context = new AsyncLocalStorage<Facts>()
// Every line written inside `work` carries these facts, also after an await.
export const within = <T>(facts: Facts, work: () => T) =>
  context.run({ ...context.getStore(), ...facts }, work)
// Runs in a context that a request already has, so facts learned later reach its last line.
export const resume = <T>(facts: Facts, work: () => T) => context.run(facts, work)
// The school of this request. Call it only with a school that was checked, because it also becomes a
// label of the numbers, and a stranger could otherwise invent any amount of them.
export function mark(school: string) {
  const store = context.getStore()
  if (store) store.school = school
}

// The second line of defence, for text that should not have come here.
export const clean = (text: string) =>
  text
    .replace(/[^\s@"'<>()]+@[^\s@"'<>()]+/g, '[address]')
    .replace(/\+?\d(?:[\s().-]{0,2}\d){7,}/g, '[number]')
    .replace(/[\w-]{20,}(?:\.[\w-]+)+|(?=[\w-]*\d)[\w-]{40,}/g, '[secret]')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .slice(0, 200)

// Where an error came from: "apps/api/src/session.ts:120". Its first line holds the message and is left out.
function places(err: Error) {
  const found: string[] = []
  const trace = String(err.stack ?? '').replace(String(err.message), '')
  for (const line of trace.split('\n')) {
    const match = /^\s+at .*?((?:apps|packages)[\\/][\w\\/.[\]-]+):(\d+):\d+\)?$/.exec(line)
    if (match) found.push(match[1].replaceAll('\\', '/') + ':' + match[2])
    if (found.length === 5) break
  }
  return found
}
function describe(err: unknown) {
  if (!(err instanceof Error)) return { error: 'Unknown' }
  const cause = err.cause as { code?: unknown } | undefined
  const code = cause?.code ?? (err as { code?: unknown }).code
  const at = places(err)
  return {
    error: clean(err.name),
    // Codes of PostgreSQL and Node, such as 23505 or ECONNREFUSED.
    ...(/^[A-Z0-9_]{3,40}$/i.test(String(code ?? '')) ? { code: String(code) } : {}),
    ...(at.length ? { at } : {}),
  }
}

let service = 'app'
export function line(level: Level, event: string, facts: Facts = {}) {
  const all = { ...context.getStore(), ...facts }
  const entry: Record<string, unknown> = {
    time: new Date().toISOString(),
    level,
    service,
    event: clean(event),
    ...(all.err === undefined ? {} : describe(all.err)),
  }
  for (const key of written) {
    const value = all[key]
    if (typeof value === 'number' && Number.isFinite(value)) entry[key] = value
    // Our own numbers for a request look like a long code, so they are checked instead of cleaned.
    else if (key === 'request' && /^[0-9a-f-]{36}$/.test(String(value))) entry[key] = value
    else if (typeof value === 'string' && value) entry[key] = clean(value)
  }
  return JSON.stringify(entry)
}
const write = (level: Level) => (event: string, facts?: Facts) => {
  // Tests that start the whole API turn the lines off.
  if (process.env.TC_LOG !== 'off') process.stdout.write(line(level, event, facts) + '\n')
}
export const log = { info: write('info'), warn: write('warn'), error: write('error') }

// Names the program in every line, and leaves a line when it stops because of a fault. Node still
// prints the whole error and exits as usual. That text stays on this server.
export function startLogging(name: string) {
  service = name
  process.on('uncaughtExceptionMonitor', (err) => log.error('Stopped by an error', { err }))
}
