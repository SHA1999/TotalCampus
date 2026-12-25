import { onboardingStateLabels, type OnboardingRow } from '@campus/contracts'

const tones: Record<OnboardingRow['state'], string> = {
  Invited: 's0',
  Collecting: 's0',
  Verifying: 's1',
  Review: 's2',
  Corrections: 's2',
  AwaitingPayment: 's1',
  CreatingStudent: 's1',
  Activating: 's1',
  Completed: 's4',
  Cancelled: 's3',
  Rejected: 's3',
}
// The case's stage, and whether the automation is stuck or held.
export function StateBadge({
  row,
}: {
  row: Pick<
    OnboardingRow,
    'state' | 'status' | 'escalated' | 'linkPending' | 'opening' | 'origin' | 'studentMissing'
  >
}) {
  return (
    <span className="onboarding-badges">
      <span className={'badge ' + tones[row.state]}>
        <i />
        {row.state === 'Invited' && row.linkPending
          ? row.origin === 'Desk'
            ? 'Opened at the desk'
            : 'Link not sent yet'
          : onboardingStateLabels[row.opening ? 'Collecting' : row.state]}
      </span>
      {row.studentMissing && <span className="badge s3">No student</span>}
      {row.status === 'Failed' && <span className="badge s3">Step failed</span>}
      {row.status === 'Paused' && <span className="badge s2">Paused</span>}
      {row.escalated && <span className="badge s3">Overdue</span>}
    </span>
  )
}
