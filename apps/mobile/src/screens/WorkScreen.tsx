import { useState } from 'react'
import type { Learning, LearnerWork } from '@campus/contracts'
import { addDays, count, missed, unchecked, waiting } from '@campus/workspace/lib/lectures'
import { pretty } from '@campus/workspace/lib/format'
import { firstName, usePhone } from './phone'
import { useData } from './store'
import { Card, Empty, Icon, List, Pending, Pill, Row, Screen, Segments, type Tone } from './ui'

type Due = Pick<LearnerWork, 'kind' | 'handIn' | 'due' | 'submitted'> & Partial<LearnerWork>
export function DuePill({ work: x, today }: { work: Due; today: string }) {
  const [tone, text]: [Tone, string] =
    x.marks != null
      ? ['good', `${x.marks} of ${x.maximum}`]
      : x.submitted
        ? x.late
          ? ['warn', 'Handed in late']
          : ['good', 'Handed in']
        : missed(x, today)
          ? ['bad', 'Missed']
          : unchecked(x, today)
            ? ['quiet', 'Not ticked yet']
            : x.due < today
              ? ['bad', 'Was due ' + pretty(x.due)]
              : x.due === today
                ? ['bad', 'Due today']
                : x.due === addDays(today, 1)
                  ? ['warn', 'Tomorrow']
                  : ['good', pretty(x.due)]
  return <Pill tone={tone}>{text}</Pill>
}

const kinds: Record<string, { title: string; kind: string }> = {
  homework: { title: 'Homework', kind: 'Assignment' },
  quizzes: { title: 'Quizzes', kind: 'Quiz' },
}

export function WorkScreen() {
  const { child, parent, today, id, go } = usePhone()
  const { data, error, reload } = useData<Learning>('learning/students/' + child.id)
  const [view, setView] = useState<'todo' | 'done'>('todo')
  const only = kinds[id ?? '']
  const work = (data?.work ?? []).filter((x) => !only || x.kind === only.kind)
  const todo = work.filter((x) => waiting(x, today)).sort((a, b) => a.due.localeCompare(b.due))
  const done = work
    .filter((x) => !waiting(x, today))
    .sort((a, b) => (b.submitted ?? b.due).localeCompare(a.submitted ?? a.due))
  const shown = view === 'todo' ? todo : done
  return (
    <Screen
      title={only?.title ?? (parent ? 'Homework' : 'Classwork')}
      perChild
      sub={
        (parent ? firstName(child.name) + ', ' : '') +
        (data ? `${todo.length} to do, ${done.length} done` : '…')
      }
    >
      {!data ? (
        <Pending error={error} reload={reload} />
      ) : (
        <>
          <Card label="Show" style={{ padding: 8 }}>
            <Segments
              label="Show"
              value={view}
              choose={setView}
              options={[
                { value: 'todo', label: `To do ${todo.length}` },
                { value: 'done', label: `Done ${done.length}` },
              ]}
            />
          </Card>
          {shown.length ? (
            <Card label={view === 'todo' ? 'To do' : 'Done'}>
              <List>
                {shown.map((x) => (
                  <Row
                    key={x.id}
                    start={<Icon name={x.kind === 'Quiz' ? 'quiz' : 'homework'} />}
                    title={x.title}
                    sub={[
                      x.subject,
                      x.minutes ? count(x.minutes, 'minute') : count(x.maximum, 'mark'),
                    ].join(', ')}
                    end={<DuePill work={x} today={today} />}
                    open={() => go('task', x.id)}
                  />
                ))}
              </List>
            </Card>
          ) : (
            <Empty icon={only?.kind === 'Quiz' ? 'quiz' : 'homework'}>
              {view === 'todo' ? 'Nothing to do right now.' : 'Nothing handed in yet.'}
            </Empty>
          )}
        </>
      )}
    </Screen>
  )
}
