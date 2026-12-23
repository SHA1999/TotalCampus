import dynamic from 'next/dynamic'
import { useState } from 'react'
import NextLink from 'next/link'
import { ArrowDown, ArrowUp, Copy, ListChecks, Paperclip, Pencil, Plus, Trash2 } from 'lucide-react'
import type { CourseLesson, CourseUnit, LessonKind, WorkRow } from '@campus/contracts'
import { Button, Dialog, useConfirmation } from '@campus/ui'
import { request } from '@campus/api-client'
import { LoadingOverlay } from '@campus/workspace/layouts/Loading'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { duration, lessonIcons, lessonNames } from '../courses/labels'
import { link } from '../shared/Frame'
import { LessonText } from '../shared/LessonText'
import { count } from '../shared/time'
import type { UnitPlace } from './ContentDialogs'

const loading = () => <LoadingOverlay />
const UnitDialog = dynamic(() => import('./ContentDialogs').then((m) => m.UnitDialog), { loading })
const LessonDialog = dynamic(() => import('./ContentDialogs').then((m) => m.LessonDialog), {
  loading,
})
// Only a course has these.
const LessonEditor = dynamic(
  () => import('../courses/editor/LessonEditor').then((m) => m.LessonEditor),
  { loading },
)
const LessonPreview = dynamic(
  () => import('../courses/LessonPreview').then((m) => m.LessonPreview),
  { loading },
)
const kinds: LessonKind[] = ['Video', 'Slides', 'Page']
type Open =
  | { kind: 'unit'; unit?: CourseUnit }
  | { kind: 'lesson'; unitId: string; lesson?: CourseLesson; type?: LessonKind }
  | { kind: 'read'; lesson: CourseLesson }

export function LessonsTab({
  at,
  units,
  author,
  about,
  removal,
  previous = 0,
  work = [],
  addQuiz,
  done,
}: {
  at: UnitPlace
  units: CourseUnit[]
  author: boolean
  about: string
  // Says who loses a unit or lesson when it is deleted.
  removal: string
  // Lessons that last year's class can pass on.
  previous?: number
  // The classwork of this class, which may hold the quiz of a lesson.
  work?: WorkRow[]
  addQuiz?: (lesson: CourseLesson) => void
  done: (message: string) => void
}) {
  const { token } = useWorkspace()
  const course = 'courseId' in at
  const [open, setOpen] = useState<Open>()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const { ask, confirmation } = useConfirmation()
  const finish = (message: string) => {
    setOpen(undefined)
    setProblem('')
    done(message)
  }
  async function send(path: string, body: object, message: string) {
    if (busy) return
    setBusy(true)
    setProblem('')
    try {
      await request(path, token, body)
      done(message)
    } catch (err) {
      setProblem((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const controls = (
    kind: 'unit' | 'lesson',
    row: { id: string; title: string; version: number },
    i: number,
    total: number,
    edit: () => void,
  ) => (
    <div className="lms-controls">
      <button className="icon" aria-label={'Edit ' + row.title} onClick={edit}>
        <Pencil size={15} />
      </button>
      {(['up', 'down'] as const).map((direction) => (
        <button
          key={direction}
          className="icon"
          aria-label={`Move ${row.title} ${direction}`}
          disabled={busy || (direction === 'up' ? i === 0 : i === total - 1)}
          onClick={() => void send('learning/move', { kind, id: row.id, direction }, 'Order saved')}
        >
          {direction === 'up' ? <ArrowUp size={15} /> : <ArrowDown size={15} />}
        </button>
      ))}
      <button
        className="icon"
        aria-label={'Delete ' + row.title}
        disabled={busy}
        onClick={async () => {
          const sure = await ask({
            title: `Delete ${row.title}?`,
            description: `This ${kind} will be removed for ${removal}.`,
            action: `Delete ${kind}`,
            destructive: true,
          })
          const body = { kind, id: row.id, version: row.version }
          if (sure)
            await send('learning/remove', body, kind === 'unit' ? 'Unit deleted' : 'Lesson deleted')
        }}
      >
        <Trash2 size={15} />
      </button>
    </div>
  )
  return (
    <section className="panel" aria-label="Lessons">
      <div className="finance-heading">
        <div>
          <h2>Lessons</h2>
          <p>{about}</p>
        </div>
        {author && (
          <Button onClick={() => setOpen({ kind: 'unit' })}>
            <Plus size={17} /> New unit
          </Button>
        )}
      </div>
      {problem && <div role="alert">{problem}</div>}
      {!units.length && (
        <div className="finance-empty">
          <p>
            {author ? 'No lessons yet. Create a unit, then add lessons to it.' : 'No lessons yet.'}
          </p>
          {previous > 0 && (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void send('learning/copy', at, 'Lessons copied from last year')}
            >
              <Copy size={16} /> Copy {count(previous, 'lesson')} from last year
            </Button>
          )}
        </div>
      )}
      {units.map((unit, i) => (
        <section className="lms-unit" key={unit.id} aria-label={unit.title}>
          <div className="lms-unit-title">
            <h3>{unit.title}</h3>
            <small>{count(unit.lessons.length, 'lesson')}</small>
            {author &&
              controls('unit', unit, i, units.length, () => setOpen({ kind: 'unit', unit }))}
          </div>
          <ul>
            {unit.lessons.map((lesson, n) => (
              <li key={lesson.id}>
                {course && <KindMark lesson={lesson} />}
                <button
                  className="lms-lesson"
                  aria-label={(course ? 'Preview ' : 'Read ') + lesson.title}
                  onClick={() => setOpen({ kind: 'read', lesson })}
                >
                  {lesson.title}
                </button>
                {!course && lesson.files.length > 0 && (
                  <small className="lms-attached">
                    <Paperclip size={13} aria-hidden /> {count(lesson.files.length, 'file')}
                  </small>
                )}
                <LessonQuiz
                  lesson={lesson}
                  quiz={work.find((x) => x.lessonId === lesson.id)}
                  add={addQuiz}
                />
                <span className={'badge ' + (lesson.published ? 's4' : 's1')}>
                  {lesson.published ? 'Published' : 'Draft'}
                </span>
                {author &&
                  controls('lesson', lesson, n, unit.lessons.length, () =>
                    setOpen({ kind: 'lesson', unitId: unit.id, lesson }),
                  )}
              </li>
            ))}
          </ul>
          {author && course && (
            <div className="course-add" role="group" aria-label={'Add to ' + unit.title}>
              {kinds.map((type) => {
                const Icon = lessonIcons[type]
                const name = lessonNames[type].toLowerCase()
                return (
                  <Button
                    key={type}
                    variant="secondary"
                    aria-label={`Add ${name} to ${unit.title}`}
                    onClick={() => setOpen({ kind: 'lesson', unitId: unit.id, type })}
                  >
                    <Icon size={16} aria-hidden /> Add {name}
                  </Button>
                )
              })}
            </div>
          )}
          {author && !course && (
            <button
              className="text-action lms-add"
              aria-label={'Add lesson to ' + unit.title}
              onClick={() => setOpen({ kind: 'lesson', unitId: unit.id })}
            >
              <Plus size={15} /> Add lesson
            </button>
          )}
        </section>
      ))}
      {open?.kind === 'unit' && (
        <UnitDialog
          at={at}
          unit={open.unit}
          close={() => setOpen(undefined)}
          done={() => finish('Unit saved')}
        />
      )}
      {open?.kind === 'lesson' && course && (
        <LessonEditor
          unitId={open.unitId}
          kind={open.lesson?.kind ?? open.type ?? 'Page'}
          lesson={open.lesson}
          close={() => setOpen(undefined)}
          done={() => finish('Lesson saved')}
        />
      )}
      {open?.kind === 'read' && course && (
        <LessonPreview lesson={open.lesson} close={() => setOpen(undefined)} />
      )}
      {open?.kind === 'lesson' && !course && (
        <LessonDialog
          unitId={open.unitId}
          lesson={open.lesson}
          close={() => setOpen(undefined)}
          done={() => finish('Lesson saved')}
        />
      )}
      {open?.kind === 'read' && !course && (
        <Dialog size="wide" title={open.lesson.title} close={() => setOpen(undefined)}>
          <div className="lms-dialog">
            {open.lesson.body || open.lesson.link || open.lesson.files.length ? (
              <LessonText {...open.lesson} />
            ) : (
              <p>This draft is empty.</p>
            )}
          </div>
        </Dialog>
      )}
      {confirmation}
    </section>
  )
}

function KindMark({ lesson }: { lesson: CourseLesson }) {
  const Icon = lessonIcons[lesson.kind]
  const questions = lesson.steps.filter((x) => x.kind === 'Question').length
  return (
    <span className="course-kind">
      <Icon size={17} aria-hidden />
      <small>
        {[
          lessonNames[lesson.kind],
          lesson.minutes && duration(lesson.minutes),
          questions && count(questions, 'question'),
        ]
          .filter(Boolean)
          .join(' · ')}
      </small>
    </span>
  )
}

function LessonQuiz({
  lesson,
  quiz,
  add,
}: {
  lesson: CourseLesson
  quiz?: WorkRow
  add?: (lesson: CourseLesson) => void
}) {
  if (quiz)
    return (
      <NextLink
        className="lms-lesson-quiz"
        href={link('work', { work: quiz.id })}
        aria-label={`Quiz for ${lesson.title}: ${quiz.submitted} of ${quiz.students} taken`}
      >
        <ListChecks size={14} aria-hidden />
        {!quiz.published
          ? 'Quiz, draft'
          : quiz.submitted
            ? `Quiz: ${quiz.submitted} of ${quiz.students} taken, average ${quiz.average ?? 0}%`
            : 'Quiz: nobody has taken it yet'}
      </NextLink>
    )
  if (!add) return null
  return (
    <button
      className="lms-lesson-quiz"
      aria-label={'Add a quiz to ' + lesson.title}
      onClick={() => add(lesson)}
    >
      <Plus size={14} aria-hidden /> Add quiz
    </button>
  )
}
