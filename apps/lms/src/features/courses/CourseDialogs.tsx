import { useState } from 'react'
import type { CourseCommand, OpenCourse } from '@campus/contracts'
import { Checkbox, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { QuizBuilder, useQuestions } from '../work/QuizBuilder'

const fields = (x: OpenCourse): CourseCommand => ({
  id: x.id,
  title: x.title,
  summary: x.summary,
  firstGrade: x.firstGrade,
  lastGrade: x.lastGrade,
  published: x.published,
  questions: x.questions,
  pass: x.pass,
  version: x.version,
})
const grades = Array.from({ length: 12 }, (_, i) => ({
  value: String(i + 1),
  label: `Class ${i + 1}`,
}))

export function CourseDialog({
  course,
  close,
  done,
}: {
  course?: OpenCourse
  close: () => void
  done: (id: string) => void
}) {
  const { token } = useWorkspace()
  const [published, setPublished] = useState(course?.published ?? false)
  return (
    <ActionDialog
      title={course ? 'Edit course' : 'New course'}
      action="Save course"
      close={close}
      submit={async (form, id) => {
        const [firstGrade, lastGrade] = ['first', 'last'].map((x) => Number(form.get(x)))
        if (firstGrade > lastGrade) throw Error('The first class must not be above the last one.')
        const body: CourseCommand = {
          ...(course ? fields(course) : { id, questions: [], pass: 60, version: 0 }),
          title: String(form.get('title')),
          summary: String(form.get('summary')),
          firstGrade,
          lastGrade,
          published,
        }
        await request('learning/courses', token, body)
        done(body.id)
      }}
    >
      <label className="full">
        Course title
        <input name="title" required minLength={2} maxLength={120} defaultValue={course?.title} />
      </label>
      <label className="full">
        Summary (optional)
        <textarea name="summary" rows={3} maxLength={2000} defaultValue={course?.summary} />
      </label>
      <label>
        From class
        <Select
          name="first"
          label="From class"
          defaultValue={String(course?.firstGrade ?? 1)}
          options={grades}
        />
      </label>
      <label>
        To class
        <Select
          name="last"
          label="To class"
          defaultValue={String(course?.lastGrade ?? 12)}
          options={grades}
        />
      </label>
      {course ? (
        <label className="full check">
          <Checkbox checked={published} onCheckedChange={(x) => setPublished(x === true)} />
          Show this course to students
        </label>
      ) : (
        <p className="full finance-copy">
          The course starts as a draft. Add lessons, then show it to students.
        </p>
      )}
    </ActionDialog>
  )
}

export function TestDialog({
  course,
  close,
  done,
}: {
  course: OpenCourse
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const quiz = useQuestions(course.questions, false)
  return (
    <ActionDialog
      title="Final test"
      action="Save test"
      size="large"
      side={
        <>
          <label>
            Pass mark (%)
            <input
              name="pass"
              type="number"
              required
              min={1}
              max={100}
              defaultValue={course.pass}
            />
          </label>
          <p className="full finance-copy">
            Students take this after every lesson and can try again. Without questions, finishing
            the lessons completes the course.
          </p>
        </>
      }
      close={close}
      submit={async (form) => {
        await request('learning/courses', token, {
          ...fields(course),
          questions: quiz.values(),
          pass: Number(form.get('pass')),
        } satisfies CourseCommand)
        done()
      }}
    >
      <QuizBuilder quiz={quiz} optional />
    </ActionDialog>
  )
}
