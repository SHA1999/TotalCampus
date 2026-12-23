import { useState } from 'react'
import type { CourseLesson, CourseLessonCommand, CourseUnit, UnitCommand } from '@campus/contracts'
import { Checkbox } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { LessonWriter } from '../ai/LessonWriter'
import { FilePicker, useUploads } from '../shared/FilePicker'

// The server accepts the same addresses.
export const linkInput = {
  type: 'url',
  inputMode: 'url',
  maxLength: 500,
  pattern: 'https://[^\\s\\/]+\\.[^\\s]+',
  'data-pattern-message': 'Enter a full address that starts with https://.',
  placeholder: 'https://',
  autoComplete: 'off',
} as const

// Lessons belong to a subject in one class, or to a self-paced course.
export type UnitPlace = { sectionId: string; subjectId: string } | { courseId: string }

export function UnitDialog({
  at,
  unit,
  close,
  done,
}: {
  at: UnitPlace
  unit?: CourseUnit
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  return (
    <ActionDialog
      title={unit ? 'Edit unit' : 'New unit'}
      action="Save unit"
      close={close}
      submit={async (form, id) => {
        await request('learning/units', token, {
          id: unit?.id ?? id,
          ...at,
          title: String(form.get('title')),
          version: unit?.version ?? 0,
        } satisfies UnitCommand)
        done()
      }}
    >
      <label className="full">
        Unit title
        <input
          name="title"
          required
          minLength={2}
          maxLength={120}
          defaultValue={unit?.title}
          placeholder="Fractions"
        />
      </label>
    </ActionDialog>
  )
}

export function LessonDialog({
  unitId,
  lesson,
  close,
  done,
}: {
  unitId: string
  lesson?: CourseLesson
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const [published, setPublished] = useState(lesson?.published ?? false)
  const [title, setTitle] = useState(lesson?.title ?? '')
  const [body, setBody] = useState(lesson?.body ?? '')
  const uploads = useUploads(lesson?.files)
  return (
    <ActionDialog
      disabled={uploads.busy}
      title={lesson ? 'Edit lesson' : 'New lesson'}
      action="Save lesson"
      size="large"
      side={
        <>
          <label className="full">
            Video or page link (optional)
            <input name="link" defaultValue={lesson?.link} {...linkInput} />
          </label>
          <FilePicker uploads={uploads} limit="staff" />
          <label className="full check">
            <Checkbox
              checked={published}
              onCheckedChange={(value) => setPublished(value === true)}
            />
            Show this lesson to students
          </label>
        </>
      }
      close={close}
      submit={async (form, id) => {
        await request('learning/lessons', token, {
          id: lesson?.id ?? id,
          unitId,
          title,
          body,
          link: String(form.get('link')),
          files: uploads.ids,
          published,
          version: lesson?.version ?? 0,
        } satisfies CourseLessonCommand)
        done()
      }}
    >
      <label className="full">
        Lesson title
        <input
          required
          minLength={2}
          maxLength={120}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <LessonWriter unitId={unitId} title={title} body={body} write={setBody} />
      <label className="full">
        Lesson text
        <textarea
          className="lms-lesson-text"
          rows={9}
          maxLength={20000}
          value={body}
          onChange={(event) => setBody(event.target.value)}
        />
      </label>
    </ActionDialog>
  )
}
