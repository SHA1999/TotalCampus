import { useState } from 'react'
import { LoaderCircle, Sparkles } from 'lucide-react'
import {
  aiQuizLimit,
  quizLevels,
  type AiQuiz,
  type AiQuizCommand,
  type ClassCard,
  type QuizQuestion,
} from '@campus/contracts'
import { Button, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { count } from '../shared/time'
import { aiOff, useAi } from './useAi'

export type QuizStart = { topic: string; level?: AiQuizCommand['level'] }

// Drafts questions into the quiz form. It sits inside that form, so Enter must not save the quiz.
export function QuizWriter({
  at,
  lesson,
  start,
  written,
  add,
}: {
  at: Pick<ClassCard, 'sectionId' | 'subjectId'>
  lesson?: { id: string; title: string }
  start?: QuizStart
  // Questions already in the form. The new ones will be different.
  written: string[]
  add: (questions: QuizQuestion[], topic: string) => void
}) {
  const { token } = useWorkspace()
  const ai = useAi()
  const [topic, setTopic] = useState(start?.topic ?? '')
  const [many, setMany] = useState('5')
  const [level, setLevel] = useState<AiQuizCommand['level']>(start?.level ?? 'Mixed')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [problem, setProblem] = useState('')
  if (!ai) return null
  if (!ai.ready)
    return (
      <p className="full lms-ai-off">
        <Sparkles size={15} aria-hidden /> {aiOff}
      </p>
    )
  if (!ai.features.includes('Quiz')) return null
  async function write() {
    if (busy) return
    setMessage('')
    const number = Number(many)
    if (!lesson && topic.trim().length < 2)
      return setProblem('Enter a topic, or choose the lesson this quiz is for.')
    if (!Number.isInteger(number) || number < 1 || number > aiQuizLimit)
      return setProblem(`Choose from 1 to ${aiQuizLimit} questions.`)
    if (written.length + number > 50) return setProblem('A quiz can have 50 questions at most.')
    setProblem('')
    setBusy(true)
    try {
      const { questions } = await request<AiQuiz>('ai/quiz', token, {
        id: crypto.randomUUID(),
        sectionId: at.sectionId,
        subjectId: at.subjectId,
        topic: topic.trim(),
        lessonId: lesson?.id ?? null,
        count: number,
        level,
        avoid: written.slice(-50),
      } satisfies AiQuizCommand)
      add(questions, topic.trim())
      setMessage(
        `${count(questions.length, 'question')} added below. ` +
          (ai!.sample
            ? 'This is sample text. A connected provider writes real questions.'
            : 'AI can be wrong, so check every answer before you save.'),
      )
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
      aria-label="Create with AI"
      aria-busy={busy}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return
        event.preventDefault()
        void write()
      }}
    >
      <strong>
        <Sparkles size={16} aria-hidden /> Create with AI
      </strong>
      <label className="lms-ai-topic">
        {lesson ? 'Topic (optional)' : 'Topic'}
        <input
          value={topic}
          maxLength={300}
          placeholder={lesson ? `All of “${lesson.title}”` : 'How shadows form'}
          onChange={(event) => setTopic(event.target.value)}
        />
      </label>
      <div className="lms-ai-row">
        <label>
          Questions
          <input
            type="number"
            inputMode="numeric"
            value={many}
            onChange={(event) => setMany(event.target.value)}
          />
        </label>
        <label>
          Level
          <Select
            label="Level"
            value={level}
            onChange={(x) => setLevel(x as typeof level)}
            options={quizLevels}
          />
        </label>
        <Button type="button" disabled={busy} onClick={() => void write()}>
          {busy ? (
            <>
              <LoaderCircle className="spin" size={16} aria-hidden /> Writing questions…
            </>
          ) : (
            <>Write {/^\d+$/.test(many) ? count(Number(many), 'question') : 'questions'}</>
          )}
        </Button>
      </div>
      {lesson && <small>Uses the text of “{lesson.title}”.</small>}
      {problem && <div role="alert">{problem}</div>}
      {message && <small role="status">{message}</small>}
    </div>
  )
}
