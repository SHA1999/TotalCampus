import { Check, X } from 'lucide-react'
import type { QuizQuestion } from '@campus/contracts'
import { count } from './time'

type Question = Omit<QuizQuestion, 'answer'> & { answer: number | null }

// A quiz on paper: what was chosen, and what was right once that may be shown.
export function Questions({
  questions,
  answers,
}: {
  questions: (Omit<Question, 'why'> & { at?: number; why?: string | null })[]
  answers?: (number | null)[]
}) {
  return (
    <ol className="lms-questions">
      {questions.map((q, i) => (
        <li key={i}>
          <strong>{q.prompt}</strong>
          <small>{count(q.marks, 'mark')}</small>
          <ul>
            {q.options.map((option, n) => {
              const chosen = answers?.[q.at ?? i] === n
              const right = q.answer === n
              const wrong = chosen && q.answer !== null && !right
              return (
                <li key={n} data-right={right || undefined} data-wrong={wrong || undefined}>
                  <span>{option}</span>
                  {right && <Check size={15} aria-hidden />}
                  {wrong && <X size={15} aria-hidden />}
                  {(chosen || right) && (
                    <small>
                      {[chosen && 'Chosen', right && 'Correct answer'].filter(Boolean).join(', ')}
                    </small>
                  )}
                </li>
              )
            })}
          </ul>
          {answers && answers[q.at ?? i] === null && <small>Not answered</small>}
          {q.why && (
            <p className="lms-why">
              <b>Why:</b> {q.why}
            </p>
          )}
        </li>
      ))}
    </ol>
  )
}
