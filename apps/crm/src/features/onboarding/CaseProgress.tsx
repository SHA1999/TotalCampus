import type { CaseWork } from '@campus/contracts'
import { Working } from '@campus/ui'

const doing: Record<CaseWork['step'], string> = {
  checks: 'Form received. Checking the details and documents…',
  approval: 'Approved. Moving on to the next step…',
  corrections: 'Sending the form back to the family…',
  student: 'Creating the student and the sign-ins…',
}
const time = (at: string) =>
  new Date(at).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'Asia/Kolkata',
  })

// In place of the steps while the automation works, so staff see that their decision was taken.
export function CaseProgress({ work }: { work: CaseWork }) {
  return (
    <section aria-label="In progress" className="onboarding-section" role="status">
      <strong>
        <Working>{doing[work.step]}</Working>
      </strong>
      {work.problem ? (
        <p className="onboarding-warning">
          This did not work the first time: {work.problem}
          {work.retryAt && ` It is tried again at ${time(work.retryAt)}.`}
        </p>
      ) : work.seconds > 20 ? (
        <p className="onboarding-warning">
          This takes longer than usual. You can close this window, and nothing has to be done again.
          If it stays like this, tell your administrator.
        </p>
      ) : (
        <p className="finance-copy">The next step appears here by itself.</p>
      )}
    </section>
  )
}
