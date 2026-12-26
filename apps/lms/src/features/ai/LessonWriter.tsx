import { useState } from 'react'
import { LoaderCircle, Sparkles } from 'lucide-react'
import type { AiLesson, AiLessonCommand } from '@campus/contracts'
import { Button, useConfirmation } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useAi } from './useAi'

// Drafts the text of a lesson from its title. The teacher edits it in the form before saving.
export function LessonWriter({
  unitId,
  title,
  body,
  write,
}: {
  unitId: string
  title: string
  body: string
  write: (body: string) => void
}) {
  const { token } = useWorkspace()
  const ai = useAi()
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [problem, setProblem] = useState('')
  const { ask, confirmation } = useConfirmation()
  if (!ai?.ready || !ai.features.includes('Lesson')) return null
  async function draft() {
    if (busy) return
    setMessage('')
    if (title.trim().length < 2) return setProblem('Fill in the lesson title first.')
    setProblem('')
    const sure =
      !body.trim() ||
      (await ask({
        title: 'Replace the lesson text?',
        description: 'The draft takes the place of the text you have now.',
        action: 'Replace text',
      }))
    if (!sure) return
    setBusy(true)
    try {
      const lesson = await request<AiLesson>('ai/lesson', token, {
        id: crypto.randomUUID(),
        unitId,
        title: title.trim(),
        notes: notes.trim(),
      } satisfies AiLessonCommand)
      write(lesson.body)
      setMessage('Draft added below. AI can be wrong, so read it before you show it to students.')
    } catch (err) {
      setProblem((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div
      className="full lms-ai"
      role="group"
      aria-label="Draft with AI"
      aria-busy={busy}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return
        event.preventDefault()
        void draft()
      }}
    >
      <strong>
        <Sparkles size={16} aria-hidden /> Draft with AI
      </strong>
      <div className="lms-ai-row">
        <label className="lms-ai-topic">
          What should it cover? (optional)
          <input
            value={notes}
            maxLength={1000}
            placeholder="Use a cricket example"
            onChange={(event) => setNotes(event.target.value)}
          />
        </label>
        <Button type="button" disabled={busy} onClick={() => void draft()}>
          {busy && <LoaderCircle className="spin" size={16} aria-hidden />}
          {busy ? 'Writing the draft…' : 'Write a draft'}
        </Button>
      </div>
      {problem && <div role="alert">{problem}</div>}
      {message && <small role="status">{message}</small>}
      {confirmation}
    </div>
  )
}
