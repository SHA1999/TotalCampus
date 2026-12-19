import { useState } from 'react'
import type {
  ClassCard,
  CourseLesson,
  CourseLessonCommand,
  CourseUnit,
  UnitCommand,
} from '@campus/contracts'
import { Checkbox } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog } from '@campus/workspace/features/forms/shared'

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

export function UnitDialog({
  at,
  unit,
  close,
  done,
}: {
  at: Pick<ClassCard, 'sectionId' | 'subjectId'>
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
          sectionId: at.sectionId,
          subjectId: at.subjectId,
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
  return (
    <ActionDialog
      title={lesson ? 'Edit lesson' : 'New lesson'}
      action="Save lesson"
      close={close}
      submit={async (form, id) => {
        await request('learning/lessons', token, {
          id: lesson?.id ?? id,
          unitId,
          title: String(form.get('title')),
          body: String(form.get('body')),
          link: String(form.get('link')),
          published,
          version: lesson?.version ?? 0,
        } satisfies CourseLessonCommand)
        done()
      }}
    >
      <label className="full">
        Lesson title
        <input name="title" required minLength={2} maxLength={120} defaultValue={lesson?.title} />
      </label>
      <label className="full">
        Lesson text
        <textarea name="body" rows={9} maxLength={20000} defaultValue={lesson?.body} />
      </label>
      <label className="full">
        Video or page link (optional)
        <input name="link" defaultValue={lesson?.link} {...linkInput} />
      </label>
      <label className="full check">
        <Checkbox checked={published} onCheckedChange={(value) => setPublished(value === true)} />
        Show this lesson to students
      </label>
    </ActionDialog>
  )
}
