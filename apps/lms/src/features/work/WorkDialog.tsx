import { useState } from 'react'
import {
  workKinds,
  type ClassCard,
  type WorkCommand,
  type WorkDetail,
  type WorkKind,
} from '@campus/contracts'
import { Checkbox, DatePicker, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { FilePicker, useUploads } from '../shared/FilePicker'
import { addDays, className } from '../shared/time'
import { QuizBuilder, useQuestions } from './QuizBuilder'

export function WorkDialog({
  classes,
  work,
  today,
  close,
  done,
}: {
  classes: Pick<ClassCard, 'sectionId' | 'subjectId' | 'grade' | 'section' | 'subject'>[]
  work?: WorkDetail
  today: string
  close: () => void
  done: (id: string) => void
}) {
  const { token } = useWorkspace()
  const [kind, setKind] = useState<WorkKind>(work?.kind ?? 'Assignment')
  const [published, setPublished] = useState(work?.published ?? true)
  const [shuffle, setShuffle] = useState(work?.shuffle ?? false)
  const questions = useQuestions(work?.questions ?? [])
  const uploads = useUploads(work?.files)
  // Answers were given to these questions, so they stay as they were.
  const locked = !!work && (work.submitted > 0 || work.started)
  const value = (x: { sectionId: string; subjectId: string }) => x.sectionId + '.' + x.subjectId
  const [place, setPlace] = useState(value(work ?? classes[0]))
  const [sectionId, subjectId] = place.split('.')
  return (
    <ActionDialog
      title={work ? 'Edit classwork' : 'New classwork'}
      action="Save classwork"
      close={close}
      disabled={uploads.busy}
      submit={async (form, id) => {
        const quiz = kind === 'Quiz'
        const minutes = locked ? work.minutes : Number(form.get('minutes')) || null
        const body = {
          id: work?.id ?? id,
          sectionId,
          subjectId,
          kind,
          title: String(form.get('title')),
          instructions: String(form.get('instructions')),
          due: String(form.get('due')),
          maximum: quiz ? 1 : locked ? work.maximum : Number(form.get('maximum')),
          questions: quiz ? questions.values() : [],
          minutes: quiz ? minutes : null,
          shuffle: quiz && shuffle,
          files: uploads.ids,
          published,
          version: work?.version ?? 0,
        } satisfies WorkCommand
        await request('learning/work', token, body)
        done(body.id)
      }}
    >
      {!work && classes.length > 1 && (
        <label className="full">
          Class
          <Select
            label="Class"
            value={place}
            onChange={setPlace}
            options={classes.map((x) => ({
              value: value(x),
              label: `${className(x)}, ${x.subject}`,
            }))}
          />
        </label>
      )}
      <label className="full">
        Title
        <input name="title" required minLength={2} maxLength={120} defaultValue={work?.title} />
      </label>
      {!work && (
        <label>
          Type
          <Select
            label="Type"
            value={kind}
            onChange={(x) => setKind(x as WorkKind)}
            options={workKinds}
          />
        </label>
      )}
      <DatePicker
        label="Due date"
        name="due"
        required
        today={today}
        defaultValue={work?.due ?? addDays(today, 7)}
      />
      {kind === 'Assignment' && (
        <label>
          Maximum marks
          <input
            name="maximum"
            type="number"
            required
            min={1}
            max={1000}
            disabled={locked}
            defaultValue={work?.maximum ?? 10}
          />
        </label>
      )}
      {kind === 'Quiz' && (
        <label>
          Time limit in minutes (optional)
          <input
            name="minutes"
            type="number"
            min={1}
            max={300}
            disabled={locked}
            defaultValue={work?.minutes ?? ''}
            placeholder="No limit"
          />
        </label>
      )}
      <label className="full">
        Instructions (optional)
        <textarea name="instructions" rows={4} maxLength={5000} defaultValue={work?.instructions} />
      </label>
      <FilePicker uploads={uploads} limit="staff" />
      {kind === 'Quiz' && locked && (
        <p className="full finance-copy">
          Students have already started, so the questions cannot change.
        </p>
      )}
      {kind === 'Quiz' && !locked && (
        <>
          <QuizBuilder quiz={questions} bank={{ sectionId, subjectId }} />
          <label className="full check">
            <Checkbox checked={shuffle} onCheckedChange={(x) => setShuffle(x === true)} />
            Show the questions in a different order to each student
          </label>
        </>
      )}
      <label className="full check">
        <Checkbox
          checked={published}
          disabled={locked}
          onCheckedChange={(x) => setPublished(x === true)}
        />
        Show this to students
      </label>
    </ActionDialog>
  )
}
