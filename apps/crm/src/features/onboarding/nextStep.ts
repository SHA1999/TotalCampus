import type { HistoryEntry, OnboardingRow } from '@campus/contracts'
import { money } from '@campus/workspace/lib/format'

const list = (names: string[]) =>
  names.length > 3
    ? names.slice(0, 3).join(', ') + ` and ${names.length - 3} more`
    : names.join(', ')

// What has to happen next on a case, in words staff can act on.
// `checks` is how many automatic checks still need a look, and `noFee` that the class has no admission fee,
// where the case itself is open.
export function nextStep(r: OnboardingRow, checks?: number, noFee = false): string {
  if (r.status === 'Failed') return 'A step failed. Open the case to see what to do.'
  if (r.status === 'Paused') return 'Paused. Resume it to continue.'
  switch (r.state) {
    case 'Invited':
    case 'Collecting':
    case 'Corrections': {
      if (r.linkPending)
        return r.origin === 'Desk'
          ? 'Fill in the form with the family and add the documents there'
          : 'Send the form link to the family'
      const wait = r.state === 'Corrections' ? 'Waiting for corrections' : 'Waiting for the form'
      return r.missingDocuments.length ? `${wait} and ${list(r.missingDocuments)}` : wait
    }
    case 'Verifying':
      return 'Automatic checks are running'
    case 'Review':
      if (!r.branch) return 'Choose the branch the student joins'
      if (r.questions) return 'Say whether this child or parent is here already'
      if (r.toVerify) return `Verify ${r.toVerify} document${r.toVerify > 1 ? 's' : ''}`
      if (r.missingDocuments.length) return `Add ${list(r.missingDocuments)}, or ask the family`
      if (checks === undefined) return 'Look over the details and approve'
      return checks
        ? `Look at the ${checks === 1 ? 'check' : checks + ' checks'} marked in yellow or red below and mark ${checks === 1 ? 'it' : 'them'} as reviewed. Then approve.`
        : noFee
          ? 'No admission fee is set for this class. Set one up, or say that this child is admitted without one. Then approve.'
          : 'Look over the details below, then choose Approve this admission. Nothing more is needed from the family.'
    case 'AwaitingPayment':
      return r.feeNet ? `Collect ${money(r.feeNet)}` : 'Collect the admission fee'
    case 'CreatingStudent':
    case 'Activating':
      return 'Creating the student record'
    case 'Completed':
      if (r.studentMissing) return 'No student was created. Open the admission again.'
      return r.unplaced ? 'Give the student a section in ERP' : 'Nothing left to do'
    default:
      return 'Closed'
  }
}

// The stages every admission passes, for the progress line on a case.
export const stages = [
  'Form and documents',
  'School review',
  'Admission fee',
  'Student created',
] as const
export function stageOf(state: OnboardingRow['state']) {
  if (state === 'Completed') return stages.length
  if (state === 'CreatingStudent' || state === 'Activating') return 3
  if (state === 'AwaitingPayment') return 2
  return state === 'Verifying' || state === 'Review' ? 1 : 0
}

const events: Record<string, string> = {
  'Started: lead.won': 'Admission case opened',
  'link.opened': 'The form was opened',
  'application.saved': 'The form was started',
  // Who sent the form is the entry before it.
  'application.submitted': 'Automatic checks started',
  'verification.passed': 'Automatic checks passed',
  'verification.exceptions': 'Automatic checks finished, staff to review',
  'review.approved': 'Case approved',
  'review.corrections': 'Sent back to the family',
  'review.rejected': 'Case rejected',
  'payment.captured': 'Fee received',
  'payment.failed': 'A payment attempt failed',
  'payment.refunded': 'The fee was refunded',
  'student.created': 'Student record created',
  'accounts.activated': 'Sign-in ready for the student',
  'onboarding.cancelled': 'Case cancelled',
}
const jobs: Record<string, string> = {
  'onboarding.open': 'Opening the case',
  'onboarding.quote': 'Working out the fee',
  'onboarding.verify': 'Checking the documents',
  'onboarding.requestPayment': 'Asking for the fee',
  'onboarding.createStudent': 'Creating the student',
  'onboarding.activate': 'Setting up the sign-in',
  'onboarding.message': 'Sending a message',
  'onboarding.close': 'Closing the case',
  'onboarding.escalate': 'Alerting a manager',
}

// History is stored in the automation's own words. Entries that changed nothing are left out.
export function readable(entry: HistoryEntry): string | null {
  const { summary } = entry
  if (summary.startsWith('Ignored ')) return null
  // The step to the next stage already says so.
  if (summary === 'All automated checks passed') return null
  if (events[summary]) return events[summary]
  const [first, ...rest] = summary.split(' ')
  if (events[first]) return [events[first], ...rest].join(' ')
  return jobs[first] ? [jobs[first], ...rest].join(' ') : summary
}
