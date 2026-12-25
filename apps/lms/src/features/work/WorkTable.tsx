import NextLink from 'next/link'
import type { LearnerWork, WorkRow } from '@campus/contracts'
import { Rows } from '@campus/workspace/features/forms/Rows'
import { pretty } from '@campus/workspace/lib/format'
import { link, type Link } from '../shared/Frame'
import { className } from '../shared/time'
import { LearnerStatus, toTick } from './status'

export function WorkTable({ work, today }: { work: WorkRow[]; today: string }) {
  return (
    <Rows
      empty="No classwork yet."
      columns={['Title', 'Class', 'Type', 'Due', 'Handed in', 'Status']}
      rows={work.map((x) => {
        const [tone, status] = !x.published
          ? ['s1', 'Draft']
          : x.toMark
            ? ['s2', x.toMark + ' to mark']
            : toTick(x, today)
              ? ['s2', 'To tick']
              : x.submitted && x.submitted === x.students
                ? ['s4', x.handIn === 'School' ? 'All brought it' : 'All marked']
                : x.due < today
                  ? ['s1', 'Past due']
                  : ['s0', 'Open']
        return {
          key: x.id,
          cells: [
            <NextLink className="lms-row-link" href={link('work', { work: x.id })} key="title">
              {x.title}
            </NextLink>,
            `${className(x)}, ${x.subject}`,
            x.kind,
            pretty(x.due, true),
            `${x.submitted} of ${x.students}`,
            <span className={'badge ' + tone} key="status">
              {status}
            </span>,
          ],
        }
      })}
    />
  )
}

export function LearnerWorkTable({
  work,
  today,
  link,
  empty,
}: {
  work: LearnerWork[]
  today: string
  link: Link
  empty: string
}) {
  return (
    <Rows
      empty={empty}
      columns={['Title', 'Subject', 'Type', 'Due', 'Status']}
      rows={work.map((x) => ({
        key: x.id,
        cells: [
          <NextLink className="lms-row-link" href={link('work', { work: x.id })} key="title">
            {x.title}
          </NextLink>,
          x.subject,
          x.kind,
          pretty(x.due, true),
          <LearnerStatus work={x} today={today} key="status" />,
        ],
      }))}
    />
  )
}
