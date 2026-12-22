import { useRef, useState } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import type { AskedQuestion } from '@campus/contracts'
import { Button } from '@campus/ui'
import { count } from './time'

export const letters = 'ABCDEF'

// One question at a time. Each choice is kept at the question's own place, whatever order it is shown in.
export function AskQuestions({
  questions,
  answers,
  choose,
}: {
  questions: AskedQuestion[]
  answers: (number | null)[]
  choose: (answers: (number | null)[]) => void
}) {
  // A quiz that was left half way opens at the first question without an answer.
  const [at, setAt] = useState(() =>
    Math.max(
      0,
      questions.findIndex((q) => answers[q.at] === null),
    ),
  )
  const prompt = useRef<HTMLSpanElement>(null)
  const q = questions[at]
  const step = (to: number) => {
    setAt(to)
    requestAnimationFrame(() => prompt.current?.focus({ preventScroll: true }))
  }
  return (
    <div className="lms-player">
      <ol className="lms-steps" aria-label="Questions">
        {questions.map((x, i) => (
          <li key={x.at}>
            <button
              type="button"
              aria-label={`Question ${i + 1}, ${answers[x.at] === null ? 'not answered' : 'answered'}`}
              aria-current={i === at ? 'step' : undefined}
              data-done={answers[x.at] !== null || undefined}
              onClick={() => step(i)}
            />
          </li>
        ))}
      </ol>
      <fieldset className="lms-ask" key={q.at}>
        <legend>
          <small>
            Question {at + 1} of {questions.length} · {count(q.marks, 'mark')}
          </small>
          <span ref={prompt} tabIndex={-1}>
            {q.prompt}
          </span>
        </legend>
        {q.options.map((option, n) => (
          <label key={n}>
            <input
              type="radio"
              name={'question-' + q.at}
              checked={answers[q.at] === n}
              onChange={() => choose(answers.map((x, i) => (i === q.at ? n : x)))}
            />
            <i aria-hidden>{letters[n]}</i>
            <span>{option}</span>
          </label>
        ))}
      </fieldset>
      {questions.length > 1 && (
        <div className="lms-player-end">
          <Button type="button" variant="secondary" disabled={!at} onClick={() => step(at - 1)}>
            <ArrowLeft size={16} aria-hidden /> Previous question
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={at === questions.length - 1}
            onClick={() => step(at + 1)}
          >
            Next question <ArrowRight size={16} aria-hidden />
          </Button>
        </div>
      )}
    </div>
  )
}
