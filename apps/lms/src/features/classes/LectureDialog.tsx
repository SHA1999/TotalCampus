import { useState } from 'react'
import type { CourseUnit, Lecture, LectureCommand } from '@campus/contracts'
import { Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { pretty } from '@campus/workspace/lib/format'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { FilePicker, useUploads } from '../shared/FilePicker'
import { dayName } from '../shared/time'
import { linkInput } from './ContentDialogs'

const none = 'none'
export function LectureDialog({
  lecture: x,
  units,
  close,
  done,
}: {
  lecture: Lecture
  units: CourseUnit[]
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const [topic, setTopic] = useState(x.topic)
  const lessons = units.flatMap((unit) => unit.lessons)
  const uploads = useUploads(x.files)
  return (
    <ActionDialog
      title="Lecture"
      disabled={uploads.busy}
      action="Save lecture"
      close={close}
      submit={async (form) => {
        const lesson = String(form.get('lesson'))
        await request('learning/lectures', token, {
          sectionId: x.sectionId,
          subjectId: x.subjectId,
          day: x.day,
          period: x.period,
          lessonId: lesson === none ? null : lesson,
          topic,
          note: String(form.get('note')),
          meeting: String(form.get('meeting')),
          recording: String(form.get('recording')),
          files: uploads.ids,
          version: x.version,
        } satisfies LectureCommand)
        done()
      }}
    >
      <p className="full finance-copy">
        {dayName(x.day)}, {pretty(x.day, true)}, period {x.period}
        {x.starts && `, ${x.starts} to ${x.ends}`}. Students and parents see this.
      </p>
      <label className="full">
        Lesson
        <Select
          name="lesson"
          label="Lesson"
          defaultValue={x.lessonId ?? none}
          onChange={(id) => {
            const lesson = lessons.find((l) => l.id === id)
            if (lesson && !topic) setTopic(lesson.title)
          }}
          options={[
            { value: none, label: 'No lesson linked' },
            ...lessons.map((l) => ({
              value: l.id,
              label: l.title + (l.published ? '' : ' (draft)'),
            })),
          ]}
        />
      </label>
      <label className="full">
        Topic
        <input
          required
          minLength={2}
          maxLength={120}
          value={topic}
          onChange={(event) => setTopic(event.target.value)}
        />
      </label>
      <label className="full">
        Note for students (optional)
        <textarea name="note" rows={3} maxLength={2000} defaultValue={x.note} />
      </label>
      <label className="full">
        Meeting link for this lecture only (optional)
        <input name="meeting" defaultValue={x.meeting} {...linkInput} />
      </label>
      <label className="full">
        Recording link (optional)
        <input name="recording" defaultValue={x.recording} {...linkInput} />
      </label>
      <FilePicker uploads={uploads} limit="staff" />
    </ActionDialog>
  )
}
