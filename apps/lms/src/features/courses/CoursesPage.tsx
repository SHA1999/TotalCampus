'use client'
import { useSearchParams } from 'next/navigation'
import { Frame } from '../shared/Frame'
import { CourseCatalog } from './CourseCatalog'
import { CourseList } from './CourseList'
import { CourseView } from './CourseView'
import { LearnerCourseView } from './LearnerCourseView'
import './courses.css'

export function CoursesPage() {
  const id = useSearchParams().get('course')
  return (
    <Frame
      at="courses"
      title="Courses"
      about="Publish mandatory and optional courses with videos, slides and questions."
      staff={() => (id ? <CourseView key={id} id={id} /> : <CourseList />)}
      learner={(learner) =>
        id ? (
          <LearnerCourseView key={id + learner.child.id} id={id} {...learner} />
        ) : (
          <CourseCatalog key={learner.child.id} {...learner} />
        )
      }
    />
  )
}
