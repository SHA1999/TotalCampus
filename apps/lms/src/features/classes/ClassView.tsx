import dynamic from 'next/dynamic'
import { useState } from 'react'
import NextLink from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Plus, Video } from 'lucide-react'
import { classTitle, type ClassDetail, type Lecture } from '@campus/contracts'
import { Button, Tabs } from '@campus/ui'
import { LoadingOverlay } from '@campus/workspace/layouts/Loading'
import { Rows } from '@campus/workspace/features/forms/Rows'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { Discussion } from '../discussion/Discussion'
import { link, Pending } from '../shared/Frame'
import { teacherLabels } from '../shared/Lectures'
import { className, count, nextLabel, useNow } from '../shared/time'
import { Week } from '../shared/Week'
import { BankTab } from '../work/BankTab'
import type { NewQuiz } from '../work/WorkDialog'
import { WorkTable } from '../work/WorkTable'
import { LessonsTab } from './LessonsTab'

const loading = () => <LoadingOverlay />
const LectureDialog = dynamic(() => import('./LectureDialog').then((m) => m.LectureDialog), {
  loading,
})
const OnlineDialog = dynamic(() => import('./OnlineDialog').then((m) => m.OnlineDialog), {
  loading,
})
const WorkDialog = dynamic(() => import('../work/WorkDialog').then((m) => m.WorkDialog), {
  loading,
})

export function ClassView({ section, subject }: { section: string; subject: string }) {
  const { token } = useWorkspace()
  const router = useRouter()
  const tab = useSearchParams().get('tab')
  const [week, setWeek] = useState<string>()
  const { data, error, reload } = useReport<ClassDetail>(
    `learning/classes/${encodeURIComponent(section)}/${encodeURIComponent(subject)}` +
      (week ? '?week=' + week : ''),
  )
  const [view, setView] = useState(tab ?? 'Lectures')
  const [lecture, setLecture] = useState<Lecture>()
  const [creating, setCreating] = useState<boolean | NewQuiz>(false)
  const [online, setOnline] = useState(false)
  const { setNotice, toast } = useNotice()
  const now = useNow()
  const back = (
    <NextLink className="text-action" href={link('classes')}>
      ← My classes
    </NextLink>
  )
  if (!data)
    return (
      <>
        {back}
        <Pending error={error} reload={reload} label="class" />
      </>
    )
  const views = [
    'Lectures',
    'Lessons',
    ...(data.mark ? ['Classwork', 'Students'] : []),
    ...(data.teach ? ['Discussion'] : []),
    ...(data.author ? ['Question bank'] : []),
  ]
  const at = { sectionId: data.sectionId, subjectId: data.subjectId }
  const lessons = data.units.flatMap((unit) => unit.lessons)
  const published = lessons.filter((x) => x.published).length
  const done = (message: string) => {
    setNotice(message)
    void reload()
  }
  return (
    <>
      <div className="lms-banner">
        {back}
        <div className="lms-banner-top">
          <h2>
            {data.subject}, {className(data)}
          </h2>
          {data.teach && (
            <Button variant="secondary" onClick={() => setOnline(true)}>
              <Video size={16} /> Online class
            </Button>
          )}
        </div>
        <p>
          {[
            data.teachers.join(', ') || 'Teacher not set',
            count(data.students, 'student'),
            'Next: ' + nextLabel(data.next, data.week.today),
          ].join(' · ')}
        </p>
        <Tabs values={views} value={view} select={setView} />
      </div>
      {error && <div role="alert">{error}</div>}
      {view === 'Lectures' && (
        <Week
          week={data.week}
          now={now}
          labels={{ title: (x) => x.topic || 'Topic not written', detail: teacherLabels.detail }}
          choose={setWeek}
          action={(x) =>
            data.teach && (
              <button
                className="text-action"
                aria-label={`${x.version ? 'Edit' : 'Write'} topic for period ${x.period} on ${x.day}`}
                onClick={() => setLecture(x)}
              >
                {x.version ? 'Edit' : 'Write topic'}
              </button>
            )
          }
        />
      )}
      {view === 'Lessons' && (
        <LessonsTab
          at={at}
          units={data.units}
          author={data.author}
          about={`Shared by every section of ${classTitle(data.grade)} that takes ${data.subject}.`}
          removal={`every section of ${classTitle(data.grade)}`}
          previous={data.previous}
          work={data.work}
          addQuiz={
            data.teach
              ? ({ id, title }) =>
                  setCreating({ title: (title + ' quiz').slice(0, 120), lesson: { id, title } })
              : undefined
          }
          done={done}
        />
      )}
      {view === 'Discussion' && data.teach && (
        <Discussion
          staff
          path={`learning/classes/${data.sectionId}/${data.subjectId}/posts`}
          save={(post) => request('learning/posts', token, { ...at, ...post })}
          removePath={(id) => `learning/posts/${id}/remove`}
        />
      )}
      {view === 'Question bank' && data.author && <BankTab detail={data} />}
      {view === 'Classwork' && (
        <section className="panel" aria-label="Classwork">
          <div className="finance-heading">
            <h2>Classwork</h2>
            {data.teach && (
              <Button onClick={() => setCreating(true)}>
                <Plus size={17} /> New classwork
              </Button>
            )}
          </div>
          <WorkTable work={data.work} today={data.week.today} />
        </section>
      )}
      {view === 'Students' && (
        <section className="panel" aria-label="Students">
          <div className="finance-heading">
            <h2>Students</h2>
          </div>
          <Rows
            empty="No students are placed in this section."
            columns={['Student', 'Roll', 'Lessons finished', 'Classwork handed in', 'Average']}
            rows={data.roster.map((x) => ({
              key: x.enrolmentId,
              cells: [
                x.student,
                x.roll,
                `${x.finished} of ${published}`,
                `${x.submitted} of ${data.work.filter((w) => w.published).length}`,
                x.percent === null ? 'Not marked' : x.percent + '%',
              ],
            }))}
          />
        </section>
      )}
      {lecture && (
        <LectureDialog
          lecture={lecture}
          units={data.units}
          close={() => setLecture(undefined)}
          done={() => {
            setLecture(undefined)
            done('Lecture saved')
          }}
        />
      )}
      {online && (
        <OnlineDialog
          detail={data}
          close={() => setOnline(false)}
          done={() => {
            setOnline(false)
            done('Settings saved')
          }}
        />
      )}
      {creating && (
        <WorkDialog
          classes={[data]}
          quiz={creating === true ? undefined : creating}
          today={data.week.today}
          close={() => setCreating(false)}
          done={(id) => router.push(link('work', { work: id }))}
        />
      )}
      {toast}
    </>
  )
}
