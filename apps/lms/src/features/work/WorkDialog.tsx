import { useState } from 'react'
import {
  handInPlaces,
  workKinds,
  type ClassCard,
  type ClassDetail,
  type HandInPlace,
  type WorkCommand,
  type WorkDetail,
  type WorkKind,
} from '@campus/contracts'
import { Checkbox, DatePicker, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog, useReport } from '@campus/workspace/features/forms/shared'
import type { QuizStart } from '../ai/QuizWriter'
import { FilePicker, useUploads } from '../shared/FilePicker'
import { addDays, className } from '../shared/time'
import { handInLabels } from './status'
import { QuizBuilder, useQuestions } from './QuizBuilder'

// What a new quiz opens with, such as the lesson it was added from.
export type NewQuiz = { title?: string; lesson?: { id: string; title: string }; ai?: QuizStart }

export function WorkDialog({
  classes,
  work,
  quiz: begin,
  today,
  close,
  done,
}: {
  classes: Pick<ClassCard, 'sectionId' | 'subjectId' | 'grade' | 'section' | 'subject'>[]
  work?: WorkDetail
  quiz?: NewQuiz
  today: string
  close: () => void
  done: (id: string) => void
}) {
  const { token } = useWorkspace()
  const [kind, setKind] = useState<WorkKind>(work?.kind ?? (begin ? 'Quiz' : 'Assignment'))
  const [title, setTitle] = useState(work?.title ?? begin?.title ?? '')
  const [published, setPublished] = useState(work?.published ?? true)
  const [shuffle, setShuffle] = useState(work?.shuffle ?? false)
  // A quiz that finishes a lesson is for learning, so its answers show at once unless the teacher says no.
  const [reveal, setReveal] = useState(work?.reveal ?? !!begin?.lesson)
  // Most homework is written in a book and goes to school.
  const [handIn, setHandIn] = useState<HandInPlace>(work?.handIn ?? 'School')
  const [lesson, setLesson] = useState(work?.lesson ?? begin?.lesson)
  const questions = useQuestions(work?.questions ?? [])
  const uploads = useUploads(work?.files)
  // Answers were given to these questions, so they stay as they were.
  const locked = !!work && (work.submitted > 0 || work.started)
  const value = (x: { sectionId: string; subjectId: string }) => x.sectionId + '.' + x.subjectId
  const [place, setPlace] = useState(value(work ?? classes[0]))
  const [sectionId, subjectId] = place.split('.')
  const quiz = kind === 'Quiz'
  return (
    <ActionDialog
      title={work ? 'Edit classwork' : begin ? 'New quiz' : 'New classwork'}
      action={begin ? 'Save quiz' : 'Save classwork'}
      close={close}
      disabled={uploads.busy}
      size={quiz && !locked ? 'large' : undefined}
      side={
        <>
          <DatePicker
            label="Due date"
            name="due"
            required
            today={today}
            defaultValue={work?.due ?? addDays(today, 7)}
          />
          {!quiz && (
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
          {quiz && (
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
            <textarea
              name="instructions"
              rows={quiz ? 2 : 4}
              maxLength={5000}
              defaultValue={work?.instructions}
            />
          </label>
          <FilePicker uploads={uploads} limit="staff" />
          {quiz && !locked && (
            <label className="full check">
              <Checkbox checked={shuffle} onCheckedChange={(x) => setShuffle(x === true)} />
              Show the questions in a different order to each student
            </label>
          )}
          {quiz && (
            <label className="full check">
              <Checkbox checked={reveal} onCheckedChange={(x) => setReveal(x === true)} />
              Show the correct answers as soon as a student hands in
            </label>
          )}
          <label className="full check">
            <Checkbox
              checked={published}
              disabled={locked}
              onCheckedChange={(x) => setPublished(x === true)}
            />
            Show this to students
          </label>
        </>
      }
      submit={async (form, id) => {
        const minutes = locked ? work.minutes : Number(form.get('minutes')) || null
        const body = {
          id: work?.id ?? id,
          sectionId,
          subjectId,
          kind,
          title,
          instructions: String(form.get('instructions')),
          due: String(form.get('due')),
          maximum: quiz ? 1 : locked ? work.maximum : Number(form.get('maximum')),
          questions: quiz ? questions.values() : [],
          minutes: quiz ? minutes : null,
          shuffle: quiz && shuffle,
          handIn: quiz ? 'App' : handIn,
          lessonId: quiz ? (lesson?.id ?? null) : null,
          reveal: quiz && reveal,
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
            onChange={(next) => {
              setPlace(next)
              setLesson(undefined)
            }}
            options={classes.map((x) => ({
              value: value(x),
              label: `${className(x)}, ${x.subject}`,
            }))}
          />
        </label>
      )}
      <label className="full">
        Title
        <input
          required
          minLength={2}
          maxLength={120}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      {!work && !begin && (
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
      {!quiz && (
        <label>
          Hand in
          <Select
            label="Hand in"
            value={handIn}
            disabled={locked}
            onChange={(x) => setHandIn(x as HandInPlace)}
            options={handInPlaces.map((x) => ({ value: x, label: handInLabels[x] }))}
          />
          <small>
            {handIn === 'School'
              ? 'Students bring it on the due date. You tick who brought it.'
              : 'Students write or upload their answer here.'}
          </small>
        </label>
      )}
      {quiz && (
        <LessonSelect
          key={place}
          path={`learning/classes/${sectionId}/${subjectId}`}
          work={work?.id}
          lesson={lesson}
          locked={locked}
          choose={setLesson}
        />
      )}
      {quiz && locked && (
        <p className="full finance-copy">
          Students have already started, so the questions cannot change.
        </p>
      )}
      {quiz && !locked && (
        <QuizBuilder
          quiz={questions}
          bank={{ sectionId, subjectId }}
          lesson={lesson}
          start={begin?.ai}
          topic={(topic) => {
            const about = topic || lesson?.title
            if (!title && about) setTitle((about + ' quiz').slice(0, 120))
          }}
        />
      )}
    </ActionDialog>
  )
}

const none = 'none'
// Handing in the quiz finishes its lesson. A lesson has one quiz in each class.
function LessonSelect({
  path,
  work,
  lesson,
  locked,
  choose,
}: {
  path: string
  work?: string
  lesson?: { id: string; title: string }
  locked: boolean
  choose: (lesson?: { id: string; title: string }) => void
}) {
  const { data, error } = useReport<ClassDetail>(path)
  const taken = new Set(data?.work.flatMap((x) => (x.id !== work && x.lessonId) || []))
  const lessons = data?.units.flatMap((x) => x.lessons).filter((x) => !taken.has(x.id)) ?? []
  // The chosen lesson shows while the list is on its way.
  const shown = lesson && !lessons.some((x) => x.id === lesson.id) ? [lesson, ...lessons] : lessons
  return (
    <label className="full">
      Lesson (optional)
      <Select
        label="Lesson"
        value={lesson?.id ?? none}
        disabled={locked || !data}
        onChange={(id) => choose(shown.find((x) => x.id === id))}
        options={[
          { value: none, label: 'Not for one lesson' },
          ...shown.map((x) => ({ value: x.id, label: x.title })),
        ]}
      />
      <small>
        {error || 'Students see the quiz at the end of this lesson. Handing it in finishes it.'}
      </small>
    </label>
  )
}
