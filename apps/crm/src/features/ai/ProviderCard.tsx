import type { AiSettings } from '@campus/contracts'
import { Button } from '@campus/ui'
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
        <span className={'badge ' + (used ? 's4' : account ? 's0' : 's1')}>
          {used ? 'In use' : account ? 'Key added' : 'Not connected'}
        </span>
      </div>
      <p>{about}</p>
      {account && (
        <dl>
          <dt>Key</dt>
          <dd>{account.hint}</dd>
          {account.address && (
            <>
              <dt>Address</dt>
              <dd>{account.address}</dd>
            </>
          )}
        </dl>
      )}
      <div className="finance-actions">
        {account ? (
          <>
            <Button variant={used ? 'secondary' : 'default'} disabled={!ready} onClick={choose}>
              {used ? 'Change model' : `Use ${name === 'Custom' ? 'this provider' : name}`}
            </Button>
            <button className="text-action" disabled={!ready} onClick={connect}>
              Replace key
            </button>
            <button className="text-action" onClick={remove}>
              Remove key
            </button>
          </>
        ) : (
          <Button variant="secondary" disabled={!ready} onClick={connect}>
            Add key
          </Button>
        )}
      </div>
    </section>
  )
}
