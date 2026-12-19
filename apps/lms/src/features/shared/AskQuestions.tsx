import type { AskedQuestion } from '@campus/contracts'
import { count } from './time'

// Questions to answer. Each choice is kept at the question's own place, whatever order it is shown in.
export function AskQuestions({
  questions,
  answers,
  choose,
}: {
  questions: AskedQuestion[]
  answers: (number | null)[]
  choose: (answers: (number | null)[]) => void
}) {
  return questions.map((q, i) => (
    <fieldset className="lms-ask" key={q.at}>
      <legend>
        {i + 1}. {q.prompt} <small>{count(q.marks, 'mark')}</small>
      </legend>
      {q.options.map((option, n) => (
        <label key={n}>
          <input
            type="radio"
            name={'question-' + q.at}
            checked={answers[q.at] === n}
            onChange={() => choose(answers.map((x, at) => (at === q.at ? n : x)))}
          />
          {option}
        </label>
      ))}
    </fieldset>
  ))
}
