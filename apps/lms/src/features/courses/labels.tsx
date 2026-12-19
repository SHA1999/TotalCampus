import type { CourseCard, LearnerCourseCard } from '@campus/contracts'

export const classRange = (x: Pick<CourseCard, 'firstGrade' | 'lastGrade'>) =>
  x.firstGrade === x.lastGrade
    ? `Class ${x.firstGrade}`
    : `Classes ${x.firstGrade} to ${x.lastGrade}`

export function CourseBadge({ course: x }: { course: LearnerCourseCard }) {
  const [tone, text] = x.certificate
    ? ['s4', 'Completed']
    : x.joined
      ? ['s2', 'In progress']
      : ['s0', 'Not started']
  return <span className={'badge ' + tone}>{text}</span>
}
