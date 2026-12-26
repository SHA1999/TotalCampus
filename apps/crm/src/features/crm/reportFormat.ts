import type { ReportFilter } from '@campus/contracts'

export const percent = (part: number, whole: number) =>
  whole ? Math.round((100 * part) / whole) : 0

export { compact, gridStep } from '@campus/workspace/lib/format'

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
