import { useState } from 'react'
import { BookOpenText, CirclePlay, Presentation, ShieldCheck, Sparkles } from 'lucide-react'
import {
  className,
  classRange as rangeOf,
  type CourseCard,
  type FamilyChild,
  type LearnerCourseCard,
  type LessonKind,
  type OpenCourse,
} from '@campus/contracts'
import { academicLabel, day, pretty } from '@campus/workspace/lib/format'

export const classRange = (x: Pick<CourseCard, 'firstGrade' | 'lastGrade'>) =>
  rangeOf(x.firstGrade, x.lastGrade)

// Two years can have a section with the same class and name.
export const sectionLabel = (x: OpenCourse['sections'][number]) =>
  `${className(x.grade)} ${x.name}, ${academicLabel(x.year)}`

export const lessonIcons: Record<LessonKind, typeof BookOpenText> = {
  Page: BookOpenText,
  Video: CirclePlay,
  Slides: Presentation,
}
export const lessonNames: Record<LessonKind, string> = {
  Page: 'Reading',
  Video: 'Video',
  Slides: 'Slides',
}
export const duration = (minutes: number) =>
  minutes < 60
    ? `${minutes} min`
    : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`

export function CourseBadge({ course: x }: { course: LearnerCourseCard }) {
  const [tone, text] = x.certificate
    ? ['s4', 'Completed']
    : x.late
      ? ['s5', 'Overdue']
      : x.joined
        ? ['s2', 'In progress']
        : ['s0', 'Not started']
  return <span className={'badge ' + tone}>{text}</span>
}

export function KindTag({ required }: { required: boolean }) {
  const Icon = required ? ShieldCheck : Sparkles
  return (
    <span className="course-tag" data-required={required || undefined}>
      <Icon size={13} aria-hidden /> {required ? 'Mandatory' : 'Optional'}
    </span>
  )
}

// A parent sees the whole course, so it must be plain why nothing can be answered.
export function ParentNote({ child }: { child: FamilyChild }) {
  if (!child.relationship) return null
  return (
    <p className="course-parent-note" role="note">
      You are signed in as a parent. You can look at this course, but only {child.name} can answer
      the questions, from their own student sign-in.
    </p>
  )
}

export function dueLabel(due: string) {
  const today = day()
  const days = Math.round((Date.parse(due) - Date.parse(today)) / 86400000)
  if (days < 0) return `Was due ${pretty(due)}`
  if (days === 0) return 'Due today'
  if (days === 1) return 'Due tomorrow'
  return days <= 7 ? `Due in ${days} days` : `Due ${pretty(due)}`
}

// The picture of a course, or a drawn one. A course always gets the same drawing.
export function CourseCover({
  course: { id, title, cover, category },
}: {
  course: Pick<CourseCard, 'id' | 'title' | 'cover' | 'category'>
}) {
  const [broken, setBroken] = useState(false)
  const look = [...id].reduce((sum, x) => sum + x.charCodeAt(0), 0) % 4
  return (
    <span className="course-cover" data-look={look} aria-hidden>
      {cover && !broken ? (
        <img src={'/api/' + cover} alt="" loading="lazy" onError={() => setBroken(true)} />
      ) : (
        <span>
          {category && <small>{category}</small>}
          <b>{title}</b>
        </span>
      )}
    </span>
  )
}
