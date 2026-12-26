import { useState } from 'react'
import type { LinkedSignIn, SignInState, SignInStatus, Slips } from '@campus/contracts'
import { request } from '@campus/api-client'
import { useConfirmation } from '@campus/ui'
import { useWorkspace } from '../../layouts/workspace'
import { day, pretty } from '../../lib/format'
import { SlipSheet } from './SlipSheet'

const tones: Record<SignInState, string> = {
  'Not sent': 's3',
  Sending: 's2',
  Sent: 's1',
  Delivered: 's4',
  'Sent by hand': 's1',
  'Not delivered': 's3',
  'Link ended': 's3',
  'Details opened': 's4',
  'Slip printed': 's1',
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
    case 'Slip printed':
      return `A slip with the password was printed${when}. Not signed in yet.`
    case 'Signed in':
      return 'Last signed in' + when + '.'
    default:
      return s.ends ? 'The details were not sent.' : 'No details were sent for this sign-in.'
  }
}

// How far the sign-in details of a parent or student have come, with a way to send new ones.
export function SignInDetails({
  signIn,
  student,
  busy,
  send,
}: {
  signIn: LinkedSignIn
  // The student whose record is open.
  student: string
  busy: boolean
  send: () => void
}) {
  const { data, token } = useWorkspace()
  const { ask, confirmation } = useConfirmation()
  const [said, setSaid] = useState('')
  const [slips, setSlips] = useState<Slips>()
  const [making, setMaking] = useState(false)
  async function print() {
    const sure = await ask({
      title: 'Print a sign-in slip?',
      description: `${signIn.name} gets a new password, which is on the slip only. The old password and any open link stop working.`,
      action: 'Print slip',
    })
    if (!sure) return
    setMaking(true)
    setSaid('')
    try {
      const body = { students: [student], only: signIn.login }
      setSlips(await request<Slips>('erp/sign-in-slips', token, body))
      setSaid('Slip made. Hand it over in a sealed envelope.')
    } catch (err) {
      setSaid((err as Error).message)
    } finally {
      setMaking(false)
    }
  }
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
        <button
          type="button"
          className="text-action"
          disabled={busy || making}
          onClick={() => void print()}
        >
          Print slip
        </button>
        {signIn.link && (
          <button type="button" className="text-action" onClick={() => void copy()}>
            Copy message
          </button>
        )}
      </div>
      <small role="status">{said}</small>
      {confirmation}
      {slips && <SlipSheet slips={slips} done={() => setSlips(undefined)} />}
    </div>
  )
}
