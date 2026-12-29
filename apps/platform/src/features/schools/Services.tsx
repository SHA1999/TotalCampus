import { Check, Minus } from 'lucide-react'
import type { SchoolDetail } from '@campus/contracts'

const uses: Record<string, string> = {
  'Online payment': 'For fees paid online',
  Email: 'For letters and replies by email',
  WhatsApp: 'For WhatsApp messages to families',
  'Calls and SMS': 'For phone calls and text messages',
  AI: 'For quizzes and other AI help',
}
const ready = (c: { provider: string | null }) => !!c.provider && c.provider !== 'Sandbox'

// What a school has connected, with the working ones first.
export function Services({ connected }: Pick<SchoolDetail, 'connected'>) {
  const working = connected.filter(ready)
  const sorted = [...working, ...connected.filter((c) => !ready(c))]
  return (
    <>
      <h2 id="connected-title">
        {working.length
          ? `${working.length} of ${connected.length} services connected`
          : 'No services connected yet'}
      </h2>
      <p>Schools enter their own keys. You see only which provider they use.</p>
      <ul className="owner-services">
        {sorted.map((c) => (
          <li key={c.name} data-ready={ready(c) || undefined}>
            <i aria-hidden>{ready(c) ? <Check size={15} /> : <Minus size={15} />}</i>
            <div>
              <b>{c.name}</b>
              <small>{uses[c.name]}</small>
            </div>
            <span>{c.provider === 'Sandbox' ? 'Practice only' : (c.provider ?? 'Not set up')}</span>
          </li>
        ))}
      </ul>
    </>
  )
}
