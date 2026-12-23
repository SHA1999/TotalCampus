import { classRange as rangeOf, type CourseCard, type LearnerCourseCard } from '@campus/contracts'

export const classRange = (x: Pick<CourseCard, 'firstGrade' | 'lastGrade'>) =>
  rangeOf(x.firstGrade, x.lastGrade)

export function CourseBadge({ course: x }: { course: LearnerCourseCard }) {
  const [tone, text] = x.certificate
    ? ['s4', 'Completed']
    : x.joined
      ? ['s2', 'In progress']
      : ['s0', 'Not started']
  return <span className={'badge ' + tone}>{text}</span>
}
