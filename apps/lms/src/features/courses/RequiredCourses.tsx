import NextLink from 'next/link'
import { ShieldCheck } from 'lucide-react'
import type { LearnerCourseCard } from '@campus/contracts'
import { useReport } from '@campus/workspace/features/forms/shared'
import type { Learner } from '../shared/Frame'
import { CourseBadge, dueLabel } from './labels'

// Mandatory courses that are not finished, for the LMS home page. Nothing shows when there are none.
export function RequiredCourses({ child, link }: Pick<Learner, 'child' | 'link'>) {
  const { data } = useReport<LearnerCourseCard[]>(`learning/students/${child.id}/courses`)
  const left = (data ?? []).filter((x) => x.required && !x.certificate)
  if (!left.length || !child.active) return null
  return (
    <section className="panel" aria-label="Mandatory courses">
      <div className="finance-heading">
        <h2>Mandatory courses</h2>
        <ShieldCheck size={18} aria-hidden />
      </div>
      <ul className="lms-list">
        {left.map((x) => (
          <li key={x.id}>
            <NextLink href={link('courses', { course: x.id })}>
              <strong>{x.title}</strong>
              <small>
                {[`${x.finished} of ${x.lessons} lessons finished`, x.due && dueLabel(x.due)]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </NextLink>
            <CourseBadge course={x} />
          </li>
        ))}
      </ul>
    </section>
  )
}
