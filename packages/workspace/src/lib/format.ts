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
export function resultOf(card: ReportCard) {
  if (card.papers.some((p) => p.marks === null && !p.absent)) return 'Incomplete'
  return card.passed ? 'Pass' : 'Needs improvement'
}
