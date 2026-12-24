import type { Command } from '@campus/contracts'

type Fields = Record<string, unknown>
const names: Record<string, string> = {
  title: 'title',
  amount: 'value',
  stage: 'stage',
  due: 'date',
  probability: 'probability',
  reason: 'reason',
  owner: 'owner',
  priority: 'priority',
  email: 'email',
  org: 'organisation',
  opted: 'WhatsApp opt-in',
  smsOpted: 'SMS agreement',
  consent: 'recording consent',
  kind: 'kind of visit',
  starts: 'date and time',
  host: 'host',
  status: 'status',
  note: 'note',
}
const fixed = ['action', 'id', 'lead', 'revision', 'version']
// The same value can be written in two ways, such as a time in two zones or an empty field left out.
const plain = (key: string, value: unknown) =>
  key === 'starts' ? Date.parse(String(value)) : (value ?? '')

// Two people edited one record. Fields this person left alone take the latest value, and the rest keep
// what they typed. "both" names the fields that the two of them changed to different values.
export function mergeRecord(mine: Command, opened: Fields, latest: Fields) {
  const both: string[] = []
  const pick = (typed: Fields, before: Fields, now: Fields, skip: string[] = []): Fields =>
    Object.fromEntries(
      Object.entries(typed).map(([key, value]) => {
        if (skip.includes(key)) return [key, value]
        if (key === 'fields')
          return [key, pick(value as Fields, before[key] as Fields, now[key] as Fields)]
        const was = plain(key, before[key])
        const is = plain(key, now[key])
        if (plain(key, value) === was) return [key, now[key] ?? value]
        if (is !== was && is !== plain(key, value)) both.push(names[key] ?? key)
        return [key, value]
      }),
    )
  const count = 'revision' in latest ? 'revision' : 'version'
  const merged = {
    ...pick(mine as Fields, opened, latest, fixed),
    [count]: latest[count],
  } as Command
  return { merged, both }
}
