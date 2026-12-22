import { Pencil, Trash2 } from 'lucide-react'
import type { AiSettings } from '@campus/contracts'
import { Button, Tooltip } from '@campus/ui'
import { ProviderIcon } from './ProviderIcon'
import type { providers } from './providers'

export function ProviderCard({
  provider: { name, title, about },
  account,
  used,
  ready,
  connect,
  choose,
  remove,
}: {
  provider: (typeof providers)[number]
  account?: AiSettings['accounts'][number]
  used: boolean
  ready: boolean
  connect: () => void
  choose: () => void
  remove: () => void
}) {
  return (
    <section className="panel ai-provider" aria-label={title} data-used={used || undefined}>
      <div>
        <ProviderIcon name={name} />
        <h3>{title}</h3>
        {account && (
          <span className={'badge ' + (used ? 's4' : 's0')}>{used ? 'In use' : 'Key added'}</span>
        )}
      </div>
      <p>{about}</p>
      {account && (
        <dl>
          <dt>Key</dt>
          <dd className="ai-key">
            <span>{account.hint}</span>
            <Tooltip label="Replace key">
              <button className="icon" aria-label="Replace key" disabled={!ready} onClick={connect}>
                <Pencil size={15} />
              </button>
            </Tooltip>
            <Tooltip label="Remove key">
              <button className="icon" aria-label="Remove key" onClick={remove}>
                <Trash2 size={15} />
              </button>
            </Tooltip>
          </dd>
          {account.address && (
            <>
              <dt>Address</dt>
              <dd>{account.address}</dd>
            </>
          )}
        </dl>
      )}
      {account ? (
        <Button variant={used ? 'secondary' : 'default'} disabled={!ready} onClick={choose}>
          {used ? 'Change model' : `Use ${name === 'Custom' ? 'this provider' : name}`}
        </Button>
      ) : (
        <Button variant="secondary" disabled={!ready} onClick={connect}>
          Add key
        </Button>
      )}
    </section>
  )
}
