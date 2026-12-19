import type { LearnerWork } from '@campus/contracts'
import { pretty } from '@campus/workspace/lib/format'
import { addDays } from '../shared/time'

// A quiz can no longer be answered after its due date. An assignment can still be handed in late.
export const missed = (x: LearnerWork, today: string) =>
  !x.submitted && x.kind === 'Quiz' && x.due < today
export const waiting = (x: LearnerWork, today: string) => !x.submitted && !missed(x, today)

export function DueBadge({ due, today }: { due: string; today: string }) {
  const [tone, text] =
    due < today
      ? ['s3', 'Was due ' + pretty(due)]
      : due === today
        ? ['s2', 'Due today']
        : due === addDays(today, 1)
          ? ['s2', 'Due tomorrow']
          : ['s0', 'Due ' + pretty(due)]
  return <span className={'badge ' + tone}>{text}</span>
}

export function LearnerStatus({ work, today }: { work: LearnerWork; today: string }) {
  const [tone, text] =
    work.marks !== null
      ? ['s4', `${work.marks} of ${work.maximum}`]
      : work.submitted
        ? ['s0', work.late ? 'Handed in late' : 'Handed in']
        : missed(work, today)
          ? ['s3', 'Missed']
          : ['', '']
  if (!text) return <DueBadge due={work.due} today={today} />
  return <span className={'badge ' + tone}>{text}</span>
}
