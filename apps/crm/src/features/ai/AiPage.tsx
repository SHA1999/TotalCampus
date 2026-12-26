'use client'
import { useState } from 'react'
import { Sparkles } from 'lucide-react'
import type { AiModel, AiSettings, AiSettingsCommand } from '@campus/contracts'
import { Button, Form, useConfirmation, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useWork } from '@campus/workspace/lib/useWork'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { AiUse } from './AiUse'
import { ConnectDialog } from './ConnectDialog'
import { ModelDialog } from './ModelDialog'
import { ProviderCard } from './ProviderCard'
import { ProviderIcon } from './ProviderIcon'
import { providers, titleOf, type LiveProvider } from './providers'
import './ai.css'

type Open =
  | { kind: 'key'; provider: LiveProvider }
  | { kind: 'model'; provider: LiveProvider; models?: AiModel[] }

export function AiPage() {
  const { token } = useWorkspace()
  const { data, error, reload } = useReport<AiSettings>('ai/settings')
  const [open, setOpen] = useState<Open>()
  const [problem, setProblem] = useState('')
  const { setNotice, toast } = useNotice()
  const { working, run } = useWork()
  const { ask, confirmation } = useConfirmation()
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="AI settings" />
    )
  const ready = data.canConnect && data.live
  async function save(fields: Partial<AiSettingsCommand>, message: string) {
    if (!data) return
    const { provider, model, dailyLimit, version } = data
    await request('ai/settings', token, { provider, model, dailyLimit, version, ...fields })
    setOpen(undefined)
    setNotice(message)
    await reload()
  }
  const attempt = (step: () => Promise<void>) =>
    run('ai', async () => {
      setProblem('')
      try {
        await step()
      } catch (err) {
        setProblem((err as Error).message)
      }
    })
  async function remove(provider: LiveProvider) {
    const sure = await ask({
      title: `Remove the ${titleOf(provider)} key?`,
      description:
        data?.provider === provider
          ? 'AI turns off for every teacher until you choose another provider.'
          : 'You can add the key again later.',
      action: 'Remove key',
      destructive: true,
    })
    if (!sure) return
    await attempt(async () => {
      await request('ai/disconnect', token, { provider })
      setNotice('Key removed')
      await reload()
    })
  }
  return (
    <div className="finance-page ai-page">
      <header className="heading">
        <div>
          <h1>AI</h1>
          <p>Teachers use it to draft quizzes and lessons, and to see what to teach again.</p>
        </div>
      </header>
      {(error || problem) && <div role="alert">{error || problem}</div>}
      <section className="panel ai-state" aria-label="AI in use" data-on={!!data.provider}>
        {data.provider && data.provider !== 'Sample' ? (
          <ProviderIcon name={data.provider} />
        ) : (
          <Sparkles size={22} aria-hidden />
        )}
        <div>
          <h2>
            {data.provider === 'Sample'
              ? 'Teachers see sample text'
              : data.provider
                ? `${titleOf(data.provider)} is on for teachers`
                : 'AI is off'}
          </h2>
          <p>
            {data.provider === 'Sample'
              ? 'The buttons work, but no AI is asked and nothing is charged.'
              : data.provider
                ? `Model: ${data.model}`
                : 'Add a key below and choose a model to turn it on.'}
          </p>
        </div>
        {data.provider ? (
          <Button
            variant="secondary"
            disabled={!!working}
            onClick={() =>
              void attempt(() => save({ provider: null, model: '' }, 'AI is off for teachers'))
            }
          >
            {working ? <Working>Saving…</Working> : 'Turn AI off'}
          </Button>
        ) : (
          !ready && (
            <Button
              variant="secondary"
              disabled={!!working}
              onClick={() =>
                void attempt(() => save({ provider: 'Sample', model: '' }, 'Sample text is on'))
              }
            >
              {working ? <Working>Saving…</Working> : 'Use sample text'}
            </Button>
          )
        )}
      </section>
      {!ready && (
        <p className="banner" role="note">
          <span>
            {data.canConnect
              ? 'Outside services are switched off on this server, so keys cannot be added. The person who runs it can turn them on.'
              : 'Keys cannot be added in the demo. In a real school, an administrator adds them here.'}
          </span>
        </p>
      )}
      <section aria-labelledby="providers-title">
        <h2 id="providers-title">Providers</h2>
        <div className="ai-providers">
          {providers.map((x) => (
            <ProviderCard
              key={x.name}
              provider={x}
              account={data.accounts.find((a) => a.provider === x.name)}
              used={data.provider === x.name}
              ready={ready}
              connect={() => setOpen({ kind: 'key', provider: x.name })}
              choose={() => setOpen({ kind: 'model', provider: x.name })}
              remove={() => void remove(x.name)}
            />
          ))}
        </div>
      </section>
      <section className="panel" aria-label="Daily limit">
        <div className="finance-heading">
          <div>
            <h2>Daily limit</h2>
            <p>
              The provider charges your school for each request. After this many in one day, AI
              stops until midnight.
            </p>
          </div>
          <Form
            key={data.version}
            className="ai-limit"
            onSubmit={(event) => {
              event.preventDefault()
              const dailyLimit = Number(new FormData(event.currentTarget).get('limit'))
              void attempt(() => save({ dailyLimit }, 'Daily limit saved'))
            }}
          >
            <input
              name="limit"
              type="number"
              aria-label="Requests a day"
              required
              min={1}
              max={5000}
              defaultValue={data.dailyLimit}
            />
            <Button variant="secondary">Save limit</Button>
          </Form>
        </div>
      </section>
      <AiUse data={data} />
      {open?.kind === 'key' && (
        <ConnectDialog
          provider={providers.find((x) => x.name === open.provider)!}
          address={data.accounts.find((a) => a.provider === open.provider)?.address}
          close={() => setOpen(undefined)}
          done={(models) => {
            // A key is of no use until a model is chosen, so that comes next.
            setOpen({ kind: 'model', provider: open.provider, models })
            void reload()
          }}
        />
      )}
      {open?.kind === 'model' && (
        <ModelDialog
          provider={open.provider}
          models={open.models}
          current={data.provider === open.provider ? data.model : ''}
          close={() => setOpen(undefined)}
          save={(model) =>
            save({ provider: open.provider, model }, `${titleOf(open.provider)} is on for teachers`)
          }
        />
      )}
      {confirmation}
      {toast}
    </div>
  )
}
