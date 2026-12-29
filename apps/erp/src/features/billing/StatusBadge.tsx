import type { BillStatus } from '@campus/contracts'

export const tones: Record<BillStatus, string> = {
  Unpaid: 's0',
  'Part paid': 's1',
  Paid: 's4',
  Overdue: 's2',
  Cancelled: 's0',
}
export function StatusBadge({ status }: { status: BillStatus }) {
  return (
    <span className={'badge ' + tones[status]}>
      <i />
      {status}
    </span>
  )
}
