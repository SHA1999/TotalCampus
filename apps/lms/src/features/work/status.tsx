import type { HandInPlace, LearnerWork, WorkRow } from '@campus/contracts'
import { pretty } from '@campus/workspace/lib/format'
import { addDays, missed, unchecked, waiting } from '../shared/time'

export { missed, waiting }

export const handInLabels: Record<HandInPlace, string> = { School: 'At school', App: 'In the app' }

// Homework that should be at school by now, while no name is ticked.
export const toTick = (x: WorkRow, today: string) =>
  x.published && x.handIn === 'School' && x.due <= today && !x.submitted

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
        : unchecked(work, today)
          ? ['s1', 'Not ticked yet']
          : missed(work, today)
            ? ['s3', 'Missed']
            : ['', '']
  if (!text) return <DueBadge due={work.due} today={today} />
  return <span className={'badge ' + tone}>{text}</span>
}
