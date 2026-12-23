import dynamic from 'next/dynamic'
import { useState } from 'react'
import NextLink from 'next/link'
import { useRouter } from 'next/navigation'
import { Plus } from 'lucide-react'
import type { CourseCard } from '@campus/contracts'
import { Button, Tabs } from '@campus/ui'
import { LoadingOverlay } from '@campus/workspace/layouts/Loading'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useReport } from '@campus/workspace/features/forms/shared'
import { link, Pending } from '../shared/Frame'
import { count } from '../shared/time'
import { classRange, CourseCover, dueLabel, duration, KindTag } from './labels'

const CourseDialog = dynamic(() => import('./CourseDialogs').then((m) => m.CourseDialog), {
  loading: () => <LoadingOverlay />,
})
const filters: Record<string, (x: CourseCard) => boolean> = {
  All: () => true,
  Mandatory: (x) => x.published && x.required,
  Optional: (x) => x.published && !x.required,
  Drafts: (x) => !x.published,
}

// Every course of the school, for the people who write them.
export function CourseList() {
  const router = useRouter()
  const { permissions: p } = useWorkspace().data
  const { data, error, reload } = useReport<CourseCard[]>('learning/courses')
  const [creating, setCreating] = useState(false)
  const [filter, setFilter] = useState('All')
  if (!data) return <Pending error={error} reload={reload} label="courses" />
  const creates =
    p.manageAcademics ||
    ['Moderator', 'Course Creator', 'Education User'].some((x) => p.profiles.includes(x as never))
  const shown = data.filter(filters[filter])
  return (
    <section aria-labelledby="courses-title">
      {error && <div role="alert">{error}</div>}
      <div className="lms-banner-top lms-title">
        <h2 id="courses-title">All courses</h2>
        {creates && (
          <Button className="course-button" onClick={() => setCreating(true)}>
            <Plus size={17} /> New course
          </Button>
        )}
      </div>
      {data.length > 0 && (
        <div className="course-filter">
          <Tabs values={Object.keys(filters)} value={filter} select={setFilter} />
        </div>
      )}
      {shown.length ? (
        <div className="course-cards">
          {shown.map((x) => (
            <NextLink
              className="panel course-card"
              key={x.id}
              href={link('courses', { course: x.id })}
            >
              <CourseCover course={x} />
              <div>
                <span className="course-card-top">
                  {x.published ? (
                    <KindTag required={x.required} />
                  ) : (
                    <span className="badge s1">Draft</span>
                  )}
                  {x.published && x.due && <small>{dueLabel(x.due)}</small>}
                </span>
                <strong>{x.title}</strong>
                <span className="course-card-about">
                  {[classRange(x), count(x.lessons, 'lesson'), x.minutes && duration(x.minutes)]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                {x.author && x.published && (
                  <span className="course-card-end">
                    <progress
                      value={x.completed}
                      max={x.learners || 1}
                      aria-label={x.title + ' completed'}
                    />
                    <small>
                      {x.learners
                        ? `${x.completed} of ${count(x.learners, 'student')} completed`
                        : x.required
                          ? 'No students in these classes yet'
                          : 'Nobody has started yet'}
                      {x.overdue > 0 && <b> · {x.overdue} overdue</b>}
                    </small>
                  </span>
                )}
              </div>
            </NextLink>
          ))}
        </div>
      ) : (
        <section className="panel">
          <p className="finance-empty">
            {data.length
              ? 'No courses here.'
              : 'No courses yet. Make one with videos, slides or reading, then publish it as mandatory or optional.'}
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
