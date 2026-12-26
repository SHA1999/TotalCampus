import { useEffect, useState } from 'react'
import type { AiModel } from '@campus/contracts'
import { Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { titleOf, type LiveProvider } from './providers'
import { TryModel } from './TryModel'

type Route = { provider: LiveProvider; model: string }

// Chooses the model for teachers, or the backup when `backupFor` names the model already in use.
// A custom provider may not have a list, so its model can be typed.
export function ModelDialog({
  providers,
  models: known,
  current,
  backupFor,
  close,
  save,
}: {
  providers: LiveProvider[]
  models?: AiModel[]
  current?: Route
  backupFor?: Route
  close: () => void
  save: (route: Route) => Promise<void>
}) {
  const { token } = useWorkspace()
  const [provider, setProvider] = useState(current?.provider ?? providers[0])
  const [models, setModels] = useState(known)
  const [problem, setProblem] = useState('')
  const [model, setModel] = useState(current?.model || known?.[0]?.id || '')
  const taken = backupFor?.provider === provider ? backupFor.model : ''
  useEffect(() => {
    if (known) return
    let open = true
    request<{ models: AiModel[] }>('ai/models', token, { provider })
      .then((x) => {
        if (!open) return
        const free = x.models.filter((m) => m.id !== taken)
        setModels(free)
        setModel((old) => old || free[0]?.id || '')
      })
      .catch((err: Error) => {
        if (!open) return
        setModels([])
        setProblem(err.message)
      })
    return () => {
      open = false
    }
  }, [known, provider, taken, token])
  // The saved model stays in the list after the provider stops listing it.
  const options = (models ?? []).map((x) => ({ value: x.id, label: x.name }))
  if (options.length && model && !options.some((x) => x.value === model))
    options.unshift({ value: model, label: model })
  return (
    <ActionDialog
      title={backupFor ? 'Choose a backup' : `Choose a ${titleOf(provider)} model`}
      action={backupFor ? 'Save backup' : 'Turn on for teachers'}
      close={close}
      disabled={!models || !model.trim()}
      submit={() => save({ provider, model: model.trim() })}
    >
      {providers.length > 1 && (
        <label className="full">
          Provider
          <Select
            label="Provider"
            value={provider}
            onChange={(x) => {
              setProvider(x as LiveProvider)
              setModels(undefined)
              setModel('')
              setProblem('')
            }}
            options={providers.map((x) => ({ value: x, label: titleOf(x) }))}
          />
        </label>
      )}
      {problem && (
        <div className="full" role="alert">
          {problem}
        </div>
      )}
      {!models ? (
        <p className="full finance-copy" role="status">
          Asking {titleOf(provider)} for its models…
        </p>
      ) : options.length ? (
        <label className="full">
          Model
          <Select label="Model" value={model} onChange={setModel} options={options} />
        </label>
      ) : (
        <label className="full">
          Model
          <input
            required
            maxLength={120}
            value={model}
            autoComplete="off"
            onChange={(event) => setModel(event.target.value)}
          />
          <small>Type the name exactly as the provider writes it.</small>
        </label>
      )}
      <p className="full finance-copy">
        {backupFor
          ? 'A model from another provider is the safest backup, because both rarely stop at the same time.'
          : 'Larger models write better questions and cost more. A smaller one is enough to start with.'}
      </p>
      {models && <TryModel key={provider + model} provider={provider} model={model.trim()} />}
    </ActionDialog>
  )
}
