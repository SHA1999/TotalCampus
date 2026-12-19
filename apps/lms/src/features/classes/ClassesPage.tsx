'use client'
import { useSearchParams } from 'next/navigation'
import type { Learning, Teaching } from '@campus/contracts'
import { useReport } from '@campus/workspace/features/forms/shared'
import { Frame, Pending, type Learner } from '../shared/Frame'
import { ClassGrid } from './ClassGrid'
import { ClassView } from './ClassView'
import { SubjectGrid } from './SubjectGrid'
import { SubjectView } from './SubjectView'

export function ClassesPage() {
  return (
    <Frame
      at="classes"
      title="My classes"
      about="Lectures, lessons and students of each class in the timetable."
      staff={() => <StaffClasses />}
      learner={(learner) => <Subjects key={learner.child.id} {...learner} />}
    />
  )
}

function StaffClasses() {
  const [section, subject] = (useSearchParams().get('class') ?? '').split('.')
  return section && subject ? (
    <ClassView key={section + subject} section={section} subject={subject} />
  ) : (
    <AllClasses />
  )
}

function AllClasses() {
  const { data, error, reload } = useReport<Teaching>('learning/teaching')
  if (!data) return <Pending error={error} reload={reload} label="classes" />
  return <ClassGrid classes={data.classes} today={data.today} />
}

function Subjects(learner: Learner) {
  const subject = useSearchParams().get('subject')
  return subject ? (
    <SubjectView key={subject} subjectId={subject} {...learner} />
  ) : (
    <AllSubjects {...learner} />
  )
}

function AllSubjects({ child, today, link }: Learner) {
  const { data, error, reload } = useReport<Learning>('learning/students/' + child.id)
  if (!data) return <Pending error={error} reload={reload} label="subjects" />
  return <SubjectGrid subjects={data.subjects} today={today} link={link} />
}
