import dynamic from 'next/dynamic'
import { useState } from 'react'
import NextLink from 'next/link'
import { useRouter } from 'next/navigation'
import { Plus } from 'lucide-react'
import type { ClassDetail, Lecture } from '@campus/contracts'
import { Button, Tabs } from '@campus/ui'
import { LoadingOverlay } from '@campus/workspace/layouts/Loading'
import { Rows } from '@campus/workspace/features/forms/Rows'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { link, Pending } from '../shared/Frame'
import { teacherLabels } from '../shared/Lectures'
import { className, count, nextLabel, useNow } from '../shared/time'
import { Week } from '../shared/Week'
import { WorkTable } from '../work/WorkTable'
import { LessonsTab } from './LessonsTab'

const loading = () => <LoadingOverlay />
const LectureDialog = dynamic(() => import('./LectureDialog').then((m) => m.LectureDialog), {
  loading,
})
const WorkDialog = dynamic(() => import('../work/WorkDialog').then((m) => m.WorkDialog), {
  loading,
})

export function ClassView({ section, subject }: { section: string; subject: string }) {
  const router = useRouter()
  const [week, setWeek] = useState<string>()
  const { data, error, reload } = useReport<ClassDetail>(
    `learning/classes/${encodeURIComponent(section)}/${encodeURIComponent(subject)}` +
      (week ? '?week=' + week : ''),
  )
  const [view, setView] = useState('Lectures')
  const [lecture, setLecture] = useState<Lecture>()
  const [creating, setCreating] = useState(false)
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
  const views = ['Lectures', 'Lessons', ...(data.mark ? ['Classwork', 'Students'] : [])]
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
        <h2>
          {data.subject}, {className(data)}
        </h2>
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
      {view === 'Lessons' && <LessonsTab detail={data} done={done} />}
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
      {creating && (
        <WorkDialog
          classes={[data]}
          today={data.week.today}
          close={() => setCreating(false)}
          done={(id) => router.push(link('work', { work: id }))}
        />
      )}
      {toast}
    </>
  )
}
