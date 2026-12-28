import type { ReportCard } from '@campus/contracts'

const dates = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' })
export const day = (d = new Date()) => dates.format(d)
export const pretty = (date: string, year = false) =>
  new Date(date).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(year ? { year: 'numeric' } : {}),
    timeZone: 'Asia/Kolkata',
  })
// Keeps paise when an amount is not in whole rupees.
export const exactMoney = (paise: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: paise % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(paise / 100)
export const money = (paise: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(paise / 100)
// The year 2026 is the school year 2026–27.
export const academicLabel = (year: number) =>
  year + '–' + String((year + 1) % 100).padStart(2, '0')
// The school year a day falls in. It starts in April.
export const schoolYear = (date: string) =>
  academicLabel(Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) < 4 ? 1 : 0))
const stamp = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
})
export const when = (iso: string) => stamp.format(new Date(iso))
const clock = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
})
export const time = (iso: string) => clock.format(new Date(iso))
// How far away a deadline is. Work that is due on a day, not at a time, passes that day too.
export function deadline(at: string, date?: string | null, now = new Date()) {
  const today = day(now)
  const on = date ?? day(new Date(at))
  const apart = Math.round((Date.parse(on) - Date.parse(today)) / 86_400_000)
  const late = date ? apart < 0 : Date.parse(at) <= now.getTime()
  if (late) {
    const minutes = Math.max(1, Math.floor((now.getTime() - Date.parse(at)) / 60_000))
    const days = date ? -apart : Math.floor(minutes / 1440)
    const text = days
      ? days + (days === 1 ? ' day' : ' days')
      : minutes < 60
        ? minutes + ' min'
        : Math.floor(minutes / 60) + ' h'
    return { late, soon: false, text: 'Overdue ' + text }
  }
  if (!apart) return { late, soon: !date, text: date ? 'Today' : 'Due ' + time(at) }
  return { late, soon: false, text: apart === 1 ? 'Due tomorrow' : 'Due ' + pretty(on) }
}
export function resultOf(card: ReportCard) {
  if (card.papers.some((p) => p.marks === null && !p.absent)) return 'Incomplete'
  return card.passed ? 'Pass' : 'Needs improvement'
}

// Short amounts for headlines: ₹45,000, ₹6.8 lakh or ₹1.2 crore. Amounts are in paise.
export function compact(paise: number) {
  const rupees = paise / 100
  const [size, unit] =
    rupees >= 9_995_000 ? [10_000_000, ' crore'] : rupees >= 100_000 ? [100_000, ' lakh'] : [1, '']
  const digits = unit ? 1 : 0
  return '₹' + (rupees / size).toLocaleString('en-IN', { maximumFractionDigits: digits }) + unit
}

// A round number for the chart's grid lines, giving at most four of them.
export function gridStep(peak: number) {
  const base = 10 ** Math.floor(Math.log10(Math.max(peak, 1)))
  return [0.2, 0.5, 1, 2, 5].map((n) => n * base).find((s) => peak / s <= 4) ?? base * 5
}
// The first day of the financial year that a day is in.
export const yearStart = (day: string) =>
  `${Number(day.slice(0, 4)) - (day.slice(5) < '04-01' ? 1 : 0)}-04-01`
