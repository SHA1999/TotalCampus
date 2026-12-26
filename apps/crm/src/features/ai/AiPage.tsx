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
import { BackupPanel } from './BackupPanel'
import { ConnectDialog } from './ConnectDialog'
import { FeaturesPanel } from './FeaturesPanel'
import { ModelDialog } from './ModelDialog'
import { ProviderCard } from './ProviderCard'
import { ProviderIcon } from './ProviderIcon'
import { providers, titleOf, type LiveProvider } from './providers'
import './ai.css'

type Open =
  | { kind: 'key'; provider: LiveProvider }
  | { kind: 'model'; provider: LiveProvider; models?: AiModel[] }
  | { kind: 'backup' }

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
  const { ready } = data
  const used =
    data.provider && data.provider !== 'Sample'
      ? { provider: data.provider, model: data.model }
      : undefined
  const connected = providers
    .map((x) => x.name)
    .filter((name) => data.accounts.some((a) => a.provider === name))
  // The choice is saved apart from the keys, so a key can go missing while its provider is still chosen.
  const lost = ready && used && !connected.includes(used.provider)
  const state = used
    ? lost
      ? {
          title: `Add the ${titleOf(used.provider)} key again`,
          text: data.backup
            ? 'The saved key can no longer be used, so only the backup is asked.'
            : 'The saved key can no longer be used, so teachers cannot use AI.',
        }
      : ready
        ? { title: `${titleOf(used.provider)} is on for teachers`, text: `Model: ${data.model}` }
        : { title: 'AI is paused', text: 'Your choices are kept, but no provider is asked.' }
    : data.provider
      ? {
          title: 'Teachers see sample text',
          text: 'The buttons work, but no AI is asked and nothing is charged.',
        }
      : { title: 'AI is off', text: 'Add a key below and choose a model to turn it on.' }
  async function save(fields: Partial<AiSettingsCommand>, message: string) {
    if (!data) return
    const { provider, model, backup, features, guidance, dailyLimit, version } = data
    const next = { provider, model, backup, features, guidance, dailyLimit, version, ...fields }
    // The backup moves up when it is chosen as the first model, and goes when AI is turned off.
    if (
      !next.provider ||
      (next.backup?.provider === next.provider && next.backup.model === next.model)
    )
      next.backup = null
    await request('ai/settings', token, next)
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
          : data?.backup?.provider === provider
            ? 'The backup is removed too. You can add the key again later.'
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
      <section
        className="panel ai-state"
        aria-label="AI in use"
        data-on={(!!used && ready && !lost) || data.provider === 'Sample'}
      >
        {used ? <ProviderIcon name={used.provider} /> : <Sparkles size={22} aria-hidden />}
        <div>
          <h2>{state.title}</h2>
          <p>{state.text}</p>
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
          data.demo && (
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
            {data.demo
              ? 'Keys cannot be added in the demo. In a real school, an administrator adds them here.'
              : 'AI cannot be set up right now. Contact the team that looks after your system.'}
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
      {used && connected.length > 0 && (
        <BackupPanel
          data={data}
          disabled={!ready || !!working}
          choose={() => setOpen({ kind: 'backup' })}
          remove={() => void attempt(() => save({ backup: null }, 'Backup removed'))}
        />
      )}
      <FeaturesPanel
        data={data}
        disabled={!!working}
        save={(fields) => void attempt(() => save(fields, 'Changes saved'))}
      />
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
          providers={[open.provider]}
          models={open.models}
          current={used?.provider === open.provider ? used : undefined}
          close={() => setOpen(undefined)}
          save={(route) => save(route, `${titleOf(route.provider)} is on for teachers`)}
        />
      )}
      {open?.kind === 'backup' && used && (
        <ModelDialog
          // Another provider comes first, because it rarely stops at the same time as the one in use.
          providers={[...connected].sort(
            (a, b) => Number(a === used.provider) - Number(b === used.provider),
          )}
          current={data.backup ?? undefined}
          backupFor={used}
          close={() => setOpen(undefined)}
          save={(backup) => save({ backup }, 'Backup saved')}
        />
      )}
      {confirmation}
      {toast}
    </div>
  )
}
