import dynamic from 'next/dynamic'
import { useState } from 'react'
import NextLink from 'next/link'
import { useRouter } from 'next/navigation'
import { classTitle, type OpenCourse } from '@campus/contracts'
import { Button, Tabs, useConfirmation } from '@campus/ui'
import { request } from '@campus/api-client'
import { pretty } from '@campus/workspace/lib/format'
import { LoadingOverlay } from '@campus/workspace/layouts/Loading'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { Rows } from '@campus/workspace/features/forms/Rows'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { LessonsTab } from '../classes/LessonsTab'
import { link, Pending } from '../shared/Frame'
import { Questions } from '../shared/Questions'
import { count } from '../shared/time'
import { classRange } from './labels'

const loading = () => <LoadingOverlay />
const CourseDialog = dynamic(() => import('./CourseDialogs').then((m) => m.CourseDialog), {
  loading,
})
const TestDialog = dynamic(() => import('./CourseDialogs').then((m) => m.TestDialog), { loading })

export function CourseView({ id }: { id: string }) {
  const { token } = useWorkspace()
  const router = useRouter()
  const { data, error, reload } = useReport<OpenCourse>(
    'learning/courses/' + encodeURIComponent(id),
  )
  const [view, setView] = useState('Lessons')
  const [open, setOpen] = useState<'course' | 'test'>()
  const [problem, setProblem] = useState('')
  const { setNotice, toast } = useNotice()
  const { ask, confirmation } = useConfirmation()
  const back = (
    <NextLink className="text-action" href={link('courses')}>
      ← Courses
    </NextLink>
  )
  if (!data)
    return (
      <>
        {back}
        <Pending error={error} reload={reload} label="course" />
      </>
    )
  const finish = (message: string) => {
    setOpen(undefined)
    setProblem('')
    setNotice(message)
    void reload()
  }
  async function remove() {
    const sure = await ask({
      title: `Delete ${data!.title}?`,
      description: 'This course will be removed for everyone.',
      action: 'Delete course',
      destructive: true,
    })
    if (!sure) return
    try {
      await request('learning/remove', token, { kind: 'course', id, version: data!.version })
      router.push(link('courses'))
    } catch (err) {
      setProblem((err as Error).message)
    }
  }
  return (
    <>
      <div className="lms-banner">
        {back}
        <div className="lms-banner-top">
          <h2>{data.title}</h2>
          {data.author && (
            <div className="finance-actions">
              <Button variant="secondary" onClick={() => setOpen('course')}>
                Edit course
              </Button>
              {!data.joined && (
                <Button variant="secondary" onClick={() => void remove()}>
                  Delete course
                </Button>
              )}
            </div>
          )}
        </div>
        <p>
          {[
            classRange(data),
            count(data.lessons, 'published lesson'),
            data.author && `${data.joined} started`,
            !data.published && 'Draft, hidden from students',
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {data.summary && <p className="lms-plain">{data.summary}</p>}
        <Tabs
          values={['Lessons', 'Final test', ...(data.author ? ['Learners'] : [])]}
          value={view}
          select={setView}
        />
      </div>
      {(error || problem) && <div role="alert">{error || problem}</div>}
      {view === 'Lessons' && (
        <LessonsTab
          at={{ courseId: data.id }}
          units={data.units}
          author={data.author}
          about="Students read these in order, at their own pace."
          removal="everyone taking this course"
          done={finish}
        />
      )}
      {view === 'Final test' && (
        <section className="panel" aria-label="Final test">
          <div className="finance-heading">
            <div>
              <h2>Final test</h2>
              <p>
                {data.questions.length
                  ? `${data.pass}% passes the test and gives the certificate.`
                  : 'Without a test, finishing every lesson gives the certificate.'}
              </p>
            </div>
            {data.author && (
              <Button variant="secondary" onClick={() => setOpen('test')}>
                {data.questions.length ? 'Edit test' : 'Write test'}
              </Button>
            )}
          </div>
          {data.questions.length > 0 && (
            <div className="lms-body">
              <Questions questions={data.questions} />
            </div>
          )}
        </section>
      )}
      {view === 'Learners' && (
        <section className="panel" aria-label="Learners">
          <div className="finance-heading">
            <h2>Learners</h2>
          </div>
          <Rows
            empty="Nobody has started this course yet."
            columns={['Student', 'Class', 'Lessons finished', 'Best test result', 'Certificate']}
            rows={data.roster.map((x) => ({
              key: x.studentId,
              cells: [
                x.student,
                x.grade ? `${classTitle(x.grade)}${x.section ? ' ' + x.section : ''}` : 'Left',
                `${x.finished} of ${data.lessons}`,
                x.best === null ? '–' : x.best + '%',
                x.certificate ? `${x.certificate}, ${pretty(x.completed!, true)}` : 'Not yet',
              ],
            }))}
          />
        </section>
      )}
      {open === 'course' && (
        <CourseDialog
          course={data}
          close={() => setOpen(undefined)}
          done={() => finish('Course saved')}
        />
      )}
      {open === 'test' && (
        <TestDialog
          course={data}
          close={() => setOpen(undefined)}
          done={() => finish('Test saved')}
        />
      )}
      {confirmation}
      {toast}
    </>
  )
}
