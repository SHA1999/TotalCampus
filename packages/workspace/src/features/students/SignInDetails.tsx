import { useState } from 'react'
import type { LinkedSignIn, SignInState, SignInStatus } from '@campus/contracts'
import { useWorkspace } from '../../layouts/workspace'
import { day, pretty } from '../../lib/format'

const tones: Record<SignInState, string> = {
  'Not sent': 's3',
  Sending: 's2',
  Sent: 's1',
  Delivered: 's4',
  'Sent by hand': 's1',
  'Not delivered': 's3',
  'Link ended': 's3',
  'Details opened': 's4',
  'Signed in': 's4',
}
export const SignInBadge = ({ state }: { state: SignInState }) => (
  <span className={'badge ' + tones[state]}>
    <i />
    {state}
  </span>
)
const on = (at: string) => pretty(day(new Date(at)), true)
// What happened, in words. An email account reports that it sent a message, not that it arrived.
export function told(s: SignInStatus) {
  const by = s.channel ? ' by ' + s.channel : ''
  const when = s.at ? ' on ' + on(s.at) : ''
  switch (s.state) {
    case 'Sending':
      return 'The message is on its way.'
    case 'Sent':
    case 'Delivered':
    case 'Sent by hand':
      return `${s.state}${by}${when}. Not opened yet.`
    case 'Not delivered':
      return s.detail
    case 'Link ended':
      return `The link ended${when} and was never opened.`
    case 'Details opened':
      return `The family saw the username and password${when}. Not signed in yet.`
    case 'Signed in':
      return 'Last signed in' + when + '.'
    default:
      return s.ends ? 'The details were not sent.' : 'No details were sent for this sign-in.'
  }
}

// How far the sign-in details of a parent or student have come, with a way to send new ones.
export function SignInDetails({
  signIn,
  busy,
  send,
}: {
  signIn: LinkedSignIn
  busy: boolean
  send: () => void
}) {
  const { data } = useWorkspace()
  const [said, setSaid] = useState('')
  const copy = () =>
    navigator.clipboard
      .writeText(
        `Dear ${signIn.name}, your sign-in for ${data.name} is ready. See your username and password here: ${signIn.link} . The link shows them once and works until ${on(signIn.ends!)}.`,
      )
      .then(
        () => setSaid('Message copied'),
        () => setSaid('The browser blocked copying.'),
      )
  return (
    <div className="record-invite" role="group" aria-label={'Sign-in details for ' + signIn.name}>
      <p>
        <SignInBadge state={signIn.state} /> {told(signIn)}
      </p>
      <div className="record-invite-actions">
        <button type="button" className="text-action" disabled={busy} onClick={send}>
          Send new sign-in details
        </button>
        {signIn.link && (
          <button type="button" className="text-action" onClick={() => void copy()}>
            Copy message
          </button>
        )}
      </div>
      <small role="status">{said}</small>
    </div>
  )
}
