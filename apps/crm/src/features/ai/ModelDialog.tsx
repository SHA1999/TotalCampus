import { useEffect, useState } from 'react'
import type { AiModel } from '@campus/contracts'
import { Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { titleOf, type LiveProvider } from './providers'

// Lists the models this key can use. A custom provider may not have a list, so its model can be typed.
export function ModelDialog({
  provider,
  models: known,
  current,
  close,
  save,
}: {
  provider: LiveProvider
  models?: AiModel[]
  current: string
  close: () => void
  save: (model: string) => Promise<void>
}) {
  const { token } = useWorkspace()
  const [models, setModels] = useState(known)
  const [problem, setProblem] = useState('')
  const [model, setModel] = useState(current || known?.[0]?.id || '')
  useEffect(() => {
    if (known) return
    let open = true
    request<{ models: AiModel[] }>('ai/models', token, { provider })
      .then((x) => {
        if (!open) return
        setModels(x.models)
        setModel((old) => old || x.models[0]?.id || '')
      })
      .catch((err: Error) => {
        if (!open) return
        setModels([])
        setProblem(err.message)
      })
    return () => {
      open = false
    }
  }, [known, provider, token])
  // The saved model stays in the list after the provider stops listing it.
  const options = (models ?? []).map((x) => ({ value: x.id, label: x.name }))
  if (options.length && model && !options.some((x) => x.value === model))
    options.unshift({ value: model, label: model })
  return (
    <ActionDialog
      title={`Choose a ${titleOf(provider)} model`}
      action="Turn on for teachers"
      close={close}
      disabled={!models || !model.trim()}
      submit={() => save(model.trim())}
    >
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
        Larger models write better questions and cost more. A smaller one is enough to start with.
      </p>
    </ActionDialog>
  )
}
