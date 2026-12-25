import dynamic from 'next/dynamic'
import { useState } from 'react'
import NextLink from 'next/link'
import { useRouter } from 'next/navigation'
import { Megaphone } from 'lucide-react'
import { className, type CourseCommand, type OpenCourse } from '@campus/contracts'
import { Button, Tabs, useConfirmation, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { LoadingOverlay } from '@campus/workspace/layouts/Loading'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useWork } from '@campus/workspace/lib/useWork'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { LessonsTab } from '../classes/LessonsTab'
import { link, Pending } from '../shared/Frame'
import { Questions } from '../shared/Questions'
import { count } from '../shared/time'
import { classRange, CourseCover, dueLabel, duration, KindTag } from './labels'
import { Learners } from './Learners'

const loading = () => <LoadingOverlay />
const CourseDialog = dynamic(() => import('./CourseDialogs').then((m) => m.CourseDialog), {
  loading,
})
const PublishDialog = dynamic(() => import('./CourseDialogs').then((m) => m.PublishDialog), {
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
  const [open, setOpen] = useState<'course' | 'test' | 'publish'>()
  const [problem, setProblem] = useState('')
  const { setNotice, toast } = useNotice()
  const { working, run } = useWork()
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
    return reload()
  }
  async function remove() {
    const sure = await ask({
      title: `Delete ${data!.title}?`,
      description: 'This course will be removed for everyone.',
      action: 'Delete course',
      destructive: true,
    })
    if (!sure) return
    await run('remove', async () => {
      try {
        await request('learning/remove', token, { kind: 'course', id, version: data!.version })
        router.push(link('courses'))
      } catch (err) {
        setProblem((err as Error).message)
      }
    })
  }
  async function unpublish() {
    const sure = await ask({
      title: `Unpublish ${data!.title}?`,
      description: 'Students stop seeing it. Their progress and certificates stay.',
      action: 'Unpublish course',
    })
    if (!sure) return
    await run('unpublish', async () => {
      try {
        const { fields } = await import('./CourseDialogs')
        const body: CourseCommand = { ...fields(data!), published: false }
        await request('learning/courses', token, body)
        await finish('Course unpublished')
      } catch (err) {
        setProblem((err as Error).message)
      }
    })
  }
  const who =
    data.sectionIds === null
      ? classRange(data)
      : data.sections
          .filter((x) => data.sectionIds!.includes(x.id))
          .map((x) => `${className(x.grade)} ${x.name}`)
          .join(', ') || 'No section'
  return (
    <>
      <div className="lms-banner">
        {back}
        <div className="course-banner">
          <CourseCover course={data} />
          <div>
            <span className="course-card-top">
              {data.published ? (
                <KindTag required={data.required} />
              ) : (
                <span className="badge s1">Draft</span>
              )}
              {data.category && <small>{data.category}</small>}
            </span>
            <h2>{data.title}</h2>
            <p>
              {[
                who,
                count(data.lessons, 'published lesson'),
                data.minutes > 0 && duration(data.minutes),
                data.published && data.due && dueLabel(data.due),
                !data.published && 'Hidden from students',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {data.summary && <p className="lms-plain">{data.summary}</p>}
            {data.author && (
              <div className="finance-actions">
                <Button className="course-button" onClick={() => setOpen('publish')}>
                  <Megaphone size={16} /> {data.published ? 'Change who takes it' : 'Publish'}
                </Button>
                <Button variant="secondary" onClick={() => setOpen('course')}>
                  Edit course
                </Button>
                {data.published && (
                  <Button variant="secondary" disabled={!!working} onClick={() => void unpublish()}>
                    {working === 'unpublish' ? <Working>Unpublishing…</Working> : 'Unpublish'}
                  </Button>
                )}
                {!data.joined && !data.published && (
                  <Button variant="secondary" disabled={!!working} onClick={() => void remove()}>
                    {working === 'remove' ? <Working>Deleting…</Working> : 'Delete course'}
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
        <Tabs
          values={['Lessons', 'Final test', ...(data.author ? ['Students'] : [])]}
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
          about="Mix videos, slides and reading. Questions can go inside any of them."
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
      {view === 'Students' && <Learners course={data} />}
      {open === 'publish' && (
        <PublishDialog
          course={data}
          close={() => setOpen(undefined)}
          done={() => finish(data.published ? 'Changes saved' : 'Course published')}
        />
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
