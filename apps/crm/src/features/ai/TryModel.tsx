import { useState } from 'react'
import { Check } from 'lucide-react'
import type { AiTry, AiTryCommand } from '@campus/contracts'
import { Button, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import type { LiveProvider } from './providers'

// Asks the model for one real question, so an administrator sees its work and its speed before teachers do.
export function TryModel({ provider, model }: { provider: LiveProvider; model: string }) {
  const { token } = useWorkspace()
  const [busy, setBusy] = useState(false)
  const [answer, setAnswer] = useState<AiTry>()
  const [problem, setProblem] = useState('')
  async function ask() {
    setBusy(true)
    setAnswer(undefined)
    setProblem('')
    try {
      setAnswer(
        await request<AiTry>('ai/try', token, {
          id: crypto.randomUUID(),
          provider,
          model,
        } satisfies AiTryCommand),
      )
    } catch (err) {
      setProblem((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="full ai-try">
      <div>
        <p>See a real quiz question from this model first. It counts as one request.</p>
        <Button
          type="button"
          variant="secondary"
          disabled={busy || !model}
          onClick={() => void ask()}
        >
          {busy ? <Working>Asking…</Working> : answer ? 'Try again' : 'Try this model'}
        </Button>
      </div>
      {problem && <div role="alert">{problem}</div>}
      {answer && (
        <div role="status">
          <p>Answered in {answer.seconds < 2 ? 'about a second' : `${answer.seconds} seconds`}</p>
          <strong>{answer.question.prompt}</strong>
          <ul>
            {answer.question.options.map((x, i) => (
              <li key={x} data-right={i === answer.question.answer || undefined}>
                {x}
                {i === answer.question.answer && <Check size={15} aria-label="Right answer" />}
              </li>
            ))}
          </ul>
          {answer.question.why && <p>{answer.question.why}</p>}
        </div>
      )}
    </div>
  )
}
