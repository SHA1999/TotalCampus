import { useState } from 'react'
import type { GuardianRecord } from '@campus/contracts'
import { useWorkspace } from '../../layouts/workspace'
import { day, pretty } from '../../lib/format'

// The message with a parent's one-time link. Someone at the office sends it, so it needs no message service.
export function Invitation({
  guardian,
  busy,
  renew,
}: {
  guardian: GuardianRecord
  busy: boolean
  renew: () => void
}) {
  const { data } = useWorkspace()
  const [said, setSaid] = useState('')
  const { link, ends } = guardian.invite!
  const ended = Date.parse(ends) <= Date.now()
  const last = pretty(day(new Date(ends)), true)
  const body = `Dear ${guardian.name}, ${data.name} has made a sign-in for you, to follow your child at school. Choose your password here: ${link} . The link works once, until ${last}.`
  const text = encodeURIComponent(body)
  const subject = encodeURIComponent('Your sign-in at ' + data.name)
  const copy = () =>
    navigator.clipboard.writeText(body).then(
      () => setSaid('Message copied'),
      () => setSaid('The browser blocked copying. Use WhatsApp or email.'),
    )
  return (
    <div className="record-invite" role="group" aria-label={'Invitation for ' + guardian.name}>
      <p>
        {ended
          ? `The invitation ended on ${last}. Make a new link to invite ${guardian.name} again.`
          : `Send this invitation to ${guardian.name}. They choose their own password. It works once, until ${last}.`}
      </p>
      <div className="record-invite-actions">
        {!ended && (
          <>
            {guardian.phone && (
              <a
                className="text-action"
                href={`https://wa.me/91${guardian.phone}?text=${text}`}
                target="_blank"
                rel="noreferrer"
              >
                Open WhatsApp
              </a>
            )}
            {guardian.email && (
              <a
                className="text-action"
                href={`mailto:${encodeURIComponent(guardian.email)}?subject=${subject}&body=${text}`}
              >
                Open email
              </a>
            )}
            <button type="button" className="text-action" onClick={() => void copy()}>
              Copy message
            </button>
          </>
        )}
        <button type="button" className="text-action" disabled={busy} onClick={renew}>
          New link
        </button>
      </div>
      <small role="status">{said}</small>
    </div>
  )
}
