'use client'
import dynamic from 'next/dynamic'
import { useState } from 'react'
import NextLink from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Plus } from 'lucide-react'
import type { CourseCard, LearnerCourseCard } from '@campus/contracts'
import { Button, short } from '@campus/ui'
import { LoadingOverlay } from '@campus/workspace/layouts/Loading'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useReport } from '@campus/workspace/features/forms/shared'
import { Progress } from '../classes/SubjectGrid'
import { Frame, link, Pending, type Learner } from '../shared/Frame'
import { count } from '../shared/time'
import { CourseView } from './CourseView'
import { classRange, CourseBadge } from './labels'
import { LearnerCourseView } from './LearnerCourseView'

const CourseDialog = dynamic(() => import('./CourseDialogs').then((m) => m.CourseDialog), {
  loading: () => <LoadingOverlay />,
})

export function CoursesPage() {
  return (
    <Frame
      at="courses"
      title="Courses"
      about="Courses that students take at their own pace, with a certificate at the end."
      staff={() => <StaffCourses />}
      learner={(learner) => <LearnerCourses key={learner.child.id} {...learner} />}
    />
  )
}

function StaffCourses() {
  const id = useSearchParams().get('course')
  return id ? <CourseView key={id} id={id} /> : <AllCourses />
}

function AllCourses() {
  const router = useRouter()
  const { permissions: p } = useWorkspace().data
  const { data, error, reload } = useReport<CourseCard[]>('learning/courses')
  const [creating, setCreating] = useState(false)
  if (!data) return <Pending error={error} reload={reload} label="courses" />
  const creates =
    p.manageAcademics ||
    ['Moderator', 'Course Creator', 'Education User'].some((x) => p.profiles.includes(x as never))
  return (
    <section aria-labelledby="courses-title">
      {error && <div role="alert">{error}</div>}
      <div className="lms-banner-top lms-title">
        <h2 id="courses-title">All courses</h2>
        {creates && (
          <Button onClick={() => setCreating(true)}>
            <Plus size={17} /> New course
          </Button>
        )}
      </div>
      {data.length ? (
        <div className="lms-cards">
          {data.map((x, i) => (
            <NextLink
              className="panel lms-card"
              key={x.id}
              href={link('courses', { course: x.id })}
            >
              <span className={`avatar tone${i % 6}`} aria-hidden>
                {short(x.title)}
              </span>
              <strong>{x.title}</strong>
              <span>{classRange(x)}</span>
              <small>
                {count(x.lessons, 'lesson')}
                {x.author && ` · ${x.joined} started · ${x.completed} completed`}
              </small>
              <small className="lms-card-end">
                <span className={'badge ' + (x.published ? 's4' : 's1')}>
                  {x.published ? 'Published' : 'Draft'}
                </span>
              </small>
            </NextLink>
          ))}
        </div>
      ) : (
        <section className="panel">
          <p className="finance-empty">
            No courses yet. A course can cover anything outside the timetable, such as study skills
            or coding.
          </p>
        </section>
      )}
      {creating && (
        <CourseDialog
          close={() => setCreating(false)}
          done={(id) => router.push(link('courses', { course: id }))}
        />
      )}
    </section>
  )
}

function LearnerCourses(learner: Learner) {
  const id = useSearchParams().get('course')
  return id ? <LearnerCourseView key={id} id={id} {...learner} /> : <Catalog {...learner} />
}

function Catalog({ child, link }: Learner) {
  const { data, error, reload } = useReport<LearnerCourseCard[]>(
    `learning/students/${child.id}/courses`,
  )
  if (!data) return <Pending error={error} reload={reload} label="courses" />
  if (!data.length)
    return (
      <section className="panel">
        <p className="finance-empty">No courses for this class yet.</p>
      </section>
    )
  return (
    <section className="lms-cards" aria-label="Courses">
      {data.map((x, i) => (
        <NextLink className="panel lms-card" key={x.id} href={link('courses', { course: x.id })}>
          <span className={`avatar tone${i % 6}`} aria-hidden>
            {short(x.title)}
          </span>
          <strong>{x.title}</strong>
          {x.summary && <span className="lms-excerpt">{x.summary}</span>}
          <Progress subject={{ subject: x.title, lessons: x.lessons, finished: x.finished }} />
          <small className="lms-card-end">
            <CourseBadge course={x} />
          </small>
        </NextLink>
      ))}
    </section>
  )
}
