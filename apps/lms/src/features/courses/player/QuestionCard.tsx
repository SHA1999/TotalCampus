import { useEffect, useRef, useState } from 'react'
import { Check, CircleCheckBig, X } from 'lucide-react'
import type { AskedStep, StepResult } from '@campus/contracts'
import { Button } from '@campus/ui'
import { letters } from '../../shared/AskQuestions'

export type Asked = Extract<AskedStep, { kind: 'Question' }>
export type Answer = (stepId: string, choice: number) => Promise<StepResult>

// A question inside a lesson. A wrong choice can be tried again until it is right.
export function QuestionCard({
  question: q,
  answer,
  go,
  goLabel = 'Continue',
  focus = false,
}: {
  question: Asked
  // Left out when someone else, such as a parent, is looking.
  answer?: Answer
  go?: () => void
  goLabel?: string
  // Takes the keyboard when it opens over a video.
  focus?: boolean
}) {
  const [choice, setChoice] = useState<number | null>(null)
  const [wrong, setWrong] = useState<number[]>([])
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState('')
  const prompt = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (focus) prompt.current?.focus({ preventScroll: true })
  }, [focus])
  async function check() {
    if (saving || choice === null || !answer) return
    setSaving(true)
    setProblem('')
    try {
      const { right } = await answer(q.id, choice)
      if (!right) {
        setWrong((old) => [...old, choice])
        setChoice(null)
      }
    } catch (err) {
      setProblem((err as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <section className="course-question" aria-label="Question">
      <small>{q.done ? 'Answered' : 'Quick check'}</small>
      <h3 ref={prompt} tabIndex={-1}>
        {q.prompt}
      </h3>
      <div role="radiogroup" aria-label={q.prompt} className="lms-ask">
        {q.options.map((option, n) => {
          const right = q.done && q.answer === n
          const missed = !q.done && wrong.includes(n)
          return (
            <label key={n} data-right={right || undefined} data-wrong={missed || undefined}>
              <input
                type="radio"
                name={'step-' + q.id}
                checked={right || choice === n}
                disabled={q.done || missed || !answer || saving}
                onChange={() => setChoice(n)}
              />
              <i aria-hidden>
                {right ? <Check size={16} /> : missed ? <X size={16} /> : letters[n]}
              </i>
              <span>{option}</span>
            </label>
          )
        })}
      </div>
      {problem && <div role="alert">{problem}</div>}
      <div className="course-question-end">
        <div role="status">
          {q.done ? (
            <p data-right>
              <CircleCheckBig size={18} aria-hidden />
              <span>
                <strong>That’s right.</strong> {q.why}
              </span>
            </p>
          ) : wrong.length > 0 && choice === null ? (
            <p data-wrong>
              <span>
                <strong>Not quite.</strong> Try another answer.
              </span>
            </p>
          ) : !answer ? (
            <p>The student answers this question.</p>
          ) : null}
        </div>
        {q.done
          ? go && (
              <Button type="button" onClick={go}>
                {goLabel}
              </Button>
            )
          : answer && (
              <Button
                type="button"
                disabled={choice === null || saving}
                onClick={() => void check()}
              >
                {saving ? 'Checking…' : 'Check answer'}
              </Button>
            )}
      </div>
    </section>
  )
}
