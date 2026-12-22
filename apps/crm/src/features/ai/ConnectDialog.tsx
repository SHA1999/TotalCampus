import type { AiConnectCommand, AiModel } from '@campus/contracts'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import type { providers } from './providers'

export function ConnectDialog({
  provider: { name, title, keys },
  address,
  close,
  done,
}: {
  provider: (typeof providers)[number]
  address?: string
  close: () => void
  done: (models: AiModel[]) => void
}) {
  const { token } = useWorkspace()
  const custom = name === 'Custom'
  return (
    <ActionDialog
      title={custom ? 'Add a custom provider' : `Add your ${title} key`}
      action="Check and save key"
      close={close}
      submit={async (form) => {
        const { models } = await request<{ models: AiModel[] }>('ai/connect', token, {
          provider: name,
          key: String(form.get('key')),
          ...(custom ? { address: String(form.get('address')).replace(/\/+$/, '') } : {}),
        } satisfies AiConnectCommand)
        done(models)
      }}
    >
      {custom && (
        <label className="full">
          Web address
          <input
            name="address"
            type="url"
            required
            maxLength={300}
            defaultValue={address}
            placeholder="https://api.example.com/v1"
            autoComplete="off"
          />
          <small>The part before /chat/completions. The provider’s own guide lists it.</small>
        </label>
      )}
      <label className="full">
        API key
        <input
          name="key"
          type="password"
          required
          minLength={8}
          maxLength={500}
          autoComplete="off"
          spellCheck={false}
        />
        <small>
          The key is encrypted on the server. Nobody can read it here again, only its last four
          characters.
        </small>
      </label>
      {keys && (
        <p className="full finance-copy">
          Create a key at{' '}
          <a className="text-action" href={keys} target="_blank" rel="noopener noreferrer">
            {keys.replace('https://', '')}
          </a>
          . The provider bills that account.
        </p>
      )}
    </ActionDialog>
  )
}
