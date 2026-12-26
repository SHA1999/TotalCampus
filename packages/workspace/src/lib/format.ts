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
