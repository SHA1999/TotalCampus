import { useState } from 'react'
import NextLink from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import type { Learning } from '@campus/contracts'
import { Tabs } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useReport } from '@campus/workspace/features/forms/shared'
import { Discussion } from '../discussion/Discussion'
import { Pending, type Learner } from '../shared/Frame'
import { nextLabel, useNow } from '../shared/time'
import { SubjectCover } from '../shared/subject'
import { Week } from '../shared/Week'
import { LearnerWorkTable } from '../work/WorkTable'
import { SubjectLessons } from './LessonReader'
import { Progress } from './SubjectGrid'

export function SubjectView({ subjectId, child, link }: Learner & { subjectId: string }) {
  const { token } = useWorkspace()
  const router = useRouter()
  const query = useSearchParams()
  const lesson = query.get('lesson') ?? undefined
  const parent = !!child.relationship
  const posts = parent ? 'Announcements' : 'Discussion'
  const views = ['Lessons', 'Lectures', 'Classwork', posts]
  const [week, setWeek] = useState<string>()
  const { data, error, reload } = useReport<Learning>(
    'learning/students/' + child.id + (week ? '?week=' + week : ''),
  )
  const [view, setView] = useState(query.get('tab') === 'posts' ? posts : 'Lessons')
  const now = useNow()
  const read = (id: string) => {
    setView('Lessons')
    router.push(link('classes', { subject: subjectId, lesson: id }))
  }
  const back = (
    <NextLink className="text-action" href={link('classes')}>
      ← My classes
    </NextLink>
  )
  const subject = data?.subjects.find((x) => x.subjectId === subjectId)
  if (!data || !subject)
    return (
      <>
        {back}
        {data ? (
          <div role="alert">This subject is not in the class timetable.</div>
        ) : (
          <Pending error={error} reload={reload} label="subject" />
        )}
      </>
    )
  return (
    <>
      <div className="lms-banner">
        {back}
        <div className="lms-subject">
          <SubjectCover subject={subject.subject} />
          <h2>{subject.subject}</h2>
        </div>
        <p>
          {subject.teachers.join(', ') || 'Teacher not set'} · Next:{' '}
          {nextLabel(subject.next, data.week.today)}
        </p>
        <div className="lms-progress">
          <Progress subject={subject} />
        </div>
        <Tabs values={views} value={view} select={setView} />
      </div>
      {error && <div role="alert">{error}</div>}
      {view === 'Lessons' && (
        <SubjectLessons
          child={child}
          subjectId={subjectId}
          chosen={lesson}
          choose={read}
          link={link}
          changed={() => void reload()}
        />
      )}
      {view === 'Lectures' && (
        <Week
          week={{
            ...data.week,
            lectures: data.week.lectures.filter((x) => x.subjectId === subjectId),
          }}
          now={now}
          labels={{ title: (x) => x.topic || 'Topic not written', detail: (x) => x.teacher }}
          choose={setWeek}
          action={(x) =>
            x.lessonId && (
              <button
                className="text-action"
                aria-label={'Read the lesson for ' + x.topic}
                onClick={() => read(x.lessonId!)}
              >
                Read lesson
              </button>
            )
          }
        />
      )}
      {view === posts && (
        <Discussion
          parent={parent}
          path={`learning/students/${child.id}/subjects/${subjectId}/posts`}
          save={({ id, parentId, body }) =>
            request(`learning/students/${child.id}/subjects/${subjectId}/posts`, token, {
              id,
              parentId,
              body,
            })
          }
          removePath={(id) => `learning/students/${child.id}/posts/${id}/remove`}
        />
      )}
      {view === 'Classwork' && (
        <section className="panel" aria-label="Classwork">
          <div className="finance-heading">
            <h2>Classwork</h2>
          </div>
          <LearnerWorkTable
            work={data.work.filter((x) => x.subjectId === subjectId)}
            today={data.week.today}
            link={link}
            empty="No classwork in this subject yet."
          />
        </section>
      )}
    </>
  )
}
