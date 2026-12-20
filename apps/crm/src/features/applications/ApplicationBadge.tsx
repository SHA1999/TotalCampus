import type { ApplicationStatus } from '@campus/contracts'

const tones: Record<ApplicationStatus, string> = {
  Submitted: 's0',
  Interview: 's1',
  Waitlisted: 's2',
  Offered: 's1',
  Accepted: 's4',
  Admitted: 's4',
  Declined: 's3',
  Rejected: 's3',
  Withdrawn: 's3',
}
export function ApplicationBadge({ status }: { status: ApplicationStatus }) {
  return (
    <span className={'badge ' + tones[status]}>
      <i />
      {status}
    </span>
  )
}
