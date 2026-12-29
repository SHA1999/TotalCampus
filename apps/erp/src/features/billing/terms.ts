import type { TermStudent } from '@campus/contracts'

export type Part = { key: number; label: string; due: string; value: string }

const iso = (date: Date) => date.toISOString().slice(0, 10)
// The same day in a later month, or the last day of a shorter month.
function monthsLater(day: string, months: number) {
  const [y, m, d] = day.split('-').map(Number)
  const last = new Date(Date.UTC(y, m + months, 0)).getUTCDate()
  return iso(new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))))
}
export const daysLater = (day: string, days: number) =>
  iso(new Date(Date.parse(day) + days * 86_400_000))

// Due dates at even distances from the first one until the academic year ends in March.
export function spreadDates(first: string, count: number, year: number) {
  const [y, m] = first.split('-').map(Number)
  const left = (year + 1 - y) * 12 + 4 - m
  const step = Math.max(1, Math.floor(left / count))
  return Array.from({ length: count }, (_, i) => monthsLater(first, i * step))
}

// Splits a sum into equal whole steps. The first part takes what is left over.
export function evenly(total: number, count: number, step: number) {
  const each = Math.floor(total / count / step) * step
  return Array.from({ length: count }, (_, i) => (i ? each : total - each * (count - 1)))
}

// Term 1, Term 2 and so on, without the names that are taken.
export function termNames(count: number, taken: string[]) {
  const used = new Set(taken.map((x) => x.toLowerCase()))
  const names: string[] = []
  for (let n = 1; names.length < count; n++) if (!used.has('term ' + n)) names.push('Term ' + n)
  return names
}

export const termChoices = Array.from({ length: 12 }, (_, i) => ({
  value: String(i + 1),
  label: i ? `In ${i + 1} terms` : 'All at once',
}))

// What a reminder is about: every overdue bill, or else the one that is due next.
export function toRemind(bills: TermStudent['bills']) {
  const open = bills.filter((b) => b.outstanding > 0)
  const late = open.filter((b) => b.status === 'Overdue')
  return late.length ? late : [...open].sort((a, b) => a.due.localeCompare(b.due)).slice(0, 1)
}
