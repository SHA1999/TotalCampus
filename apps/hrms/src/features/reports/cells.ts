import type { ReportCell, ReportColumn } from '@campus/contracts'
import { exactMoney, pretty } from '@campus/workspace/lib/format'

export function shownCell(cell: ReportCell, kind: ReportColumn['kind']) {
  if (cell === null) return kind === 'mark' ? '' : '–'
  if (kind === 'money') return exactMoney(Number(cell))
  if (kind === 'date') return pretty(String(cell), true)
  return String(cell)
}
// A spreadsheet needs plain numbers and dates that it can sort.
export const plainCell = (cell: ReportCell, kind: ReportColumn['kind']) =>
  cell === null ? '' : kind === 'money' ? (Number(cell) / 100).toFixed(2) : String(cell)
