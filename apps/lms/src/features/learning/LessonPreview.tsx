import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useEffect, useState } from 'react'
import { BookOpen, Check } from 'lucide-react'
import { type Enrollment, type Lesson } from '@campus/contracts'
import { Button, Dialog, Form } from '@campus/ui'
import { request } from '@campus/api-client'

export function LessonPreview({
  student,
  token,
  close,
  refresh,
}: {
  student: Enrollment
  token: string
  close: () => void
  refresh: () => void
}) {
  const { grade } = useWorkspace().data.permissions
  const [lesson, setLesson] = useState<Lesson>()
  const [complete, setComplete] = useState(student.lessonComplete)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const path = 'students/' + student.id + '/lesson'
  useEffect(() => {
    request<Lesson>(path, token)
      .then(setLesson)
      .catch((err) => setError(err.message))
  }, [path, token])
  return (
    <Dialog
      title="Lesson preview"
      close={() => {
        if (!saving) close()
      }}
    >
      <Form
        onSubmit={async (ev) => {
          ev.preventDefault()
          if (!grade || saving || complete) return
          const answer = Number(new FormData(ev.currentTarget).get('answer'))
          setSaving(true)
          setError('')
          try {
            const result = await request<{ correct: boolean }>(path, token, { answer })
            if (result.correct) {
              setComplete(true)
              refresh()
            } else setError('Try again. Use the worked example above to check your answer.')
          } catch (err) {
            setError((err as Error).message)
          } finally {
            setSaving(false)
          }
        }}
      >
        <div className="lesson">
          <small>
            <BookOpen size={16} />
            {student.course} · {student.student}
          </small>
          {lesson ? (
            <>
              <h3>{lesson.title}</h3>
              <p>{lesson.text}</p>
              <label>
                {lesson.question}
                {grade && !complete && (
                  <input
                    aria-label="Your answer"
                    name="answer"
                    required
                    type="number"
                    step="1"
                    placeholder="Enter a whole number"
                  />
                )}
              </label>
              {complete ? (
                <strong role="status">
                  <Check size={18} />
                  Lesson completed
                </strong>
              ) : !grade ? (
                <p className="muted">Preview only</p>
              ) : (
                <p className="muted">A correct answer saves demo progress for {student.student}.</p>
              )}
            </>
          ) : (
            !error && <p>Opening lesson…</p>
          )}
          {error && <div role="alert">{error}</div>}
        </div>
        <footer>
          <Button disabled={saving} type="button" variant="secondary" onClick={close}>
            {complete ? 'Done' : 'Cancel'}
          </Button>
          {grade && !complete && lesson && (
            <Button disabled={saving} type="submit">
              {saving ? 'Checking…' : 'Check answer'}
            </Button>
          )}
        </footer>
      </Form>
    </Dialog>
  )
}
