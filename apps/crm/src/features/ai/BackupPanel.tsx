import { LifeBuoy } from 'lucide-react'
import type { AiSettings } from '@campus/contracts'
import { Button } from '@campus/ui'
import { titleOf } from './providers'

export function BackupPanel({
  data: { backup, accounts },
  disabled,
  choose,
  remove,
}: {
  data: AiSettings
  disabled: boolean
  choose: () => void
  remove: () => void
}) {
  const lost = backup && !accounts.some((x) => x.provider === backup.provider)
  return (
    <section className="panel ai-state" aria-label="Backup">
      <LifeBuoy size={22} aria-hidden />
      <div>
        <h2>{backup ? `Backup: ${titleOf(backup.provider)}` : 'No backup'}</h2>
        <p>
          {lost
            ? `Its saved key can no longer be used. Add the ${titleOf(backup.provider)} key again.`
            : backup
              ? `Model: ${backup.model}. It is asked when the first model does not answer.`
              : 'Choose a second model to ask when the first one is busy or does not answer.'}
        </p>
      </div>
      {backup && (
        <Button variant="secondary" disabled={disabled} onClick={remove}>
          Remove backup
        </Button>
      )}
      <Button variant="secondary" disabled={disabled} onClick={choose}>
        {backup ? 'Change backup' : 'Choose backup'}
      </Button>
    </section>
  )
}
