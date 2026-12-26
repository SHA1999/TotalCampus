import type { PlatformInvoice } from '@campus/contracts'

const name = (month: string, add = 0) => {
  const [year, number] = month.split('-').map(Number)
  return new Date(Date.UTC(year, number - 1 + add, 1)).toLocaleDateString('en-GB', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}
export const periodOf = (x: Pick<PlatformInvoice, 'month' | 'months'>) =>
  x.months === 1 ? name(x.month) : `${name(x.month)} to ${name(x.month, x.months - 1)}`
// The months an invoice can start in: the last three, this one and the next two.
export const startMonths = (today: string) =>
  [-3, -2, -1, 0, 1, 2].map((add) => {
    const [year, number] = today.split('-').map(Number)
    const value = new Date(Date.UTC(year, number - 1 + add, 1)).toISOString().slice(0, 7)
    return { value, label: name(value) }
  })
