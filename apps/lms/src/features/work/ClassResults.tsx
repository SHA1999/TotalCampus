import { useState } from 'react'
import { LoaderCircle, Sparkles } from 'lucide-react'
import type { AiAdvice, QuizResults, WorkDetail } from '@campus/contracts'
import { Button } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useAi } from '../ai/useAi'
import { count } from '../shared/time'

type Ranked = QuizResults['questions'][number] & {
  prompt: string
  options: string[]
  answer: number
  number: number
  percent: number
}
// The questions of a quiz, hardest first.
export const hardest = (work: WorkDetail, results: QuizResults): Ranked[] =>
  results.questions
    .map((x, i) => ({
      ...x,
      ...work.questions[i],
      number: i + 1,
      percent: Math.round((x.correct * 100) / results.taken),
    }))
    .sort((a, b) => a.percent - b.percent || a.number - b.number)

export function ClassResults({
  work,
  results,
  practise,
}: {
  work: WorkDetail
  results: QuizResults
  practise?: () => void
}) {
  const missing = work.roster.filter((x) => !x.submission).map((x) => x.student)
  const ranked = hardest(work, results)
  return (
    <section className="lms-results" aria-label="Class results">
      <div className="lms-hero lms-hero-results">
        <div>
          <h2>
            {results.taken} of {results.students} took the quiz
          </h2>
          <p>
            {missing.length
              ? `Not yet: ${missing.slice(0, 6).join(', ')}${missing.length > 6 ? ` and ${missing.length - 6} more` : ''}.`
              : 'Everyone has handed it in.'}
          </p>
        </div>
        <dl>
          <div>
            <dt>Average</dt>
            <dd>{results.average}%</dd>
          </div>
          <div>
            <dt>Highest</dt>
            <dd>{results.highest}%</dd>
          </div>
          <div>
            <dt>Lowest</dt>
            <dd>{results.lowest}%</dd>
          </div>
        </dl>
      </div>
      <div className="lms-columns">
        <section className="panel lms-body" aria-label="Mistakes">
          <h3>Questions, hardest first</h3>
          <Mistakes questions={ranked.slice(0, 5)} taken={results.taken} />
          {ranked.length > 5 && (
            <details>
              <summary>Show the other {count(ranked.length - 5, 'question')}</summary>
              <Mistakes questions={ranked.slice(5)} taken={results.taken} />
            </details>
          )}
        </section>
        <div className="lms-stack">
          <section className="panel lms-body" aria-label="Marks">
            <h3>How the marks spread</h3>
            <Spread spread={results.spread} />
          </section>
          {work.teach && <Advice work={work} practise={practise} />}
        </div>
      </div>
    </section>
  )
}

function Mistakes({ questions, taken }: { questions: Ranked[]; taken: number }) {
  return (
    <ol className="lms-mistakes">
      {questions.map((q) => {
        const wrong = q.options
          .map((option, n) => ({ option, n, chosen: q.chosen[n] }))
          .filter((x) => x.n !== q.answer && x.chosen)
          .sort((a, b) => b.chosen - a.chosen)[0]
        return (
          <li key={q.number}>
            <div>
              <strong>
                {q.number}. {q.prompt}
              </strong>
              <span>
                {q.correct} of {taken} right
              </span>
            </div>
            <progress
              value={q.percent}
              max={100}
              data-low={q.percent < 50 || undefined}
              aria-label={`Question ${q.number}: ${q.percent}% right`}
            />
            {wrong ? (
              <small>
                {count(wrong.chosen, 'student')} chose “{wrong.option}”. The answer is “
                {q.options[q.answer]}”.
              </small>
            ) : (
              q.correct < taken && <small>{count(q.blank, 'student')} left it blank.</small>
            )}
          </li>
        )
      })}
    </ol>
  )
}

const bands = ['0–19%', '20–39%', '40–59%', '60–79%', '80–100%']
function Spread({ spread }: { spread: number[] }) {
  const most = Math.max(...spread, 1)
  return (
    <ul className="lms-spread">
      {spread.map((n, i) => (
        <li key={i}>
          <span>{n}</span>
          <i style={{ height: `${(n / most) * 100}%` }} data-empty={!n || undefined} aria-hidden />
          <small>{bands[i]}</small>
        </li>
      ))}
    </ul>
  )
}

// Asks AI what to teach again. Only counts and questions are sent, never a student's name.
function Advice({ work, practise }: { work: WorkDetail; practise?: () => void }) {
  const { token } = useWorkspace()
  const ai = useAi()
  const advises = ai?.ready && ai.features.includes('Class advice')
  const [advice, setAdvice] = useState<AiAdvice>()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  async function ask() {
    setBusy(true)
    setProblem('')
    try {
      const id = crypto.randomUUID()
      setAdvice(await request<AiAdvice>(`ai/work/${work.id}/advice`, token, { id }))
    } catch (err) {
      setProblem((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="panel lms-body lms-advice" aria-label="What to teach again">
      <h3>What to teach again</h3>
      {advice ? (
        <div role="status">
          <p className="lms-plain">{advice.summary}</p>
          <ol>
            {advice.steps.map((x, i) => (
              <li key={i}>
                <strong>{x.mistake}</strong>
                <span>{x.reteach}</span>
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <p>
          {advises
            ? 'AI reads which answers the class chose, without names, and suggests how to explain it again.'
            : 'Give the class a short practice quiz on the questions they missed.'}
        </p>
      )}
      {problem && <div role="alert">{problem}</div>}
      <div className="finance-actions">
        {advises && (
          <Button
            variant={advice ? 'secondary' : 'default'}
            disabled={busy}
            onClick={() => void ask()}
          >
            {busy ? (
              <LoaderCircle className="spin" size={16} aria-hidden />
            ) : (
              <Sparkles size={16} aria-hidden />
            )}
            {busy ? 'Reading the answers…' : advice ? 'Suggest again' : 'Suggest what to reteach'}
          </Button>
        )}
        {practise && (
          <Button variant="secondary" onClick={practise}>
            Make a practice quiz
          </Button>
        )}
      </div>
    </section>
  )
}
