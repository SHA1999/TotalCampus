import dynamic from 'next/dynamic'
import { useState } from 'react'
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react'
import type { ClassDetail, CourseLesson, CourseUnit } from '@campus/contracts'
import { Button, Dialog, useConfirmation } from '@campus/ui'
import { request } from '@campus/api-client'
import { LoadingOverlay } from '@campus/workspace/layouts/Loading'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LessonText } from '../shared/LessonText'
import { count } from '../shared/time'

const loading = () => <LoadingOverlay />
const UnitDialog = dynamic(() => import('./ContentDialogs').then((m) => m.UnitDialog), { loading })
const LessonDialog = dynamic(() => import('./ContentDialogs').then((m) => m.LessonDialog), {
  loading,
})
type Open =
  | { kind: 'unit'; unit?: CourseUnit }
  | { kind: 'lesson'; unitId: string; lesson?: CourseLesson }
  | { kind: 'read'; lesson: CourseLesson }

export function LessonsTab({
  detail,
  done,
}: {
  detail: ClassDetail
  done: (message: string) => void
}) {
  const { token } = useWorkspace()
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
            description: `This ${kind} will be removed for every section of Class ${detail.grade}.`,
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
          <p>
            Shared by every section of Class {detail.grade} that takes {detail.subject}.
          </p>
        </div>
        {detail.author && (
          <Button onClick={() => setOpen({ kind: 'unit' })}>
            <Plus size={17} /> New unit
          </Button>
        )}
      </div>
      {problem && <div role="alert">{problem}</div>}
      {!detail.units.length && (
        <p className="finance-empty">
          {detail.author
            ? 'No lessons yet. Create a unit, then add lessons to it.'
            : 'No lessons yet.'}
        </p>
      )}
      {detail.units.map((unit, i) => (
        <section className="lms-unit" key={unit.id} aria-label={unit.title}>
          <div className="lms-unit-title">
            <h3>{unit.title}</h3>
            <small>{count(unit.lessons.length, 'lesson')}</small>
            {detail.author &&
              controls('unit', unit, i, detail.units.length, () => setOpen({ kind: 'unit', unit }))}
          </div>
          <ul>
            {unit.lessons.map((lesson, n) => (
              <li key={lesson.id}>
                <button
                  className="lms-lesson"
                  aria-label={'Read ' + lesson.title}
                  onClick={() => setOpen({ kind: 'read', lesson })}
                >
                  {lesson.title}
                </button>
                <span className={'badge ' + (lesson.published ? 's4' : 's1')}>
                  {lesson.published ? 'Published' : 'Draft'}
                </span>
                {detail.author &&
                  controls('lesson', lesson, n, unit.lessons.length, () =>
                    setOpen({ kind: 'lesson', unitId: unit.id, lesson }),
                  )}
              </li>
            ))}
          </ul>
          {detail.author && (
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
          at={detail}
          unit={open.unit}
          close={() => setOpen(undefined)}
          done={() => finish('Unit saved')}
        />
      )}
      {open?.kind === 'lesson' && (
        <LessonDialog
          unitId={open.unitId}
          lesson={open.lesson}
          close={() => setOpen(undefined)}
          done={() => finish('Lesson saved')}
        />
      )}
      {open?.kind === 'read' && (
        <Dialog title={open.lesson.title} close={() => setOpen(undefined)}>
          <div className="lms-dialog">
            {open.lesson.body || open.lesson.link ? (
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
