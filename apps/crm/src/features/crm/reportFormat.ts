import type { ReportFilter } from '@campus/contracts'

export const percent = (part: number, whole: number) =>
  whole ? Math.round((100 * part) / whole) : 0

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

export const everyone = 'All owners'
export const reportChoice = (period: string, owner: string) =>
  ({ period, ...(owner === everyone ? {} : { owner }) }) satisfies ReportFilter
export const reportQuery = (period: string, owner: string) =>
  new URLSearchParams(reportChoice(period, owner)).toString()

export const periods = (years: string[]) => [
  { value: 'all', label: 'All time' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
  { value: '365', label: 'Last 12 months' },
  ...years.map((y) => ({ value: 'year:' + y, label: 'Joining ' + y })),
]
