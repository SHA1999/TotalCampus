import { useEffect, useState } from 'react'
import { type Workspace, type Interaction } from '@campus/contracts'
import { Phone, PhoneOff } from 'lucide-react'
import { Button, Dialog } from '@campus/ui'
import { Send } from '@/features/crm/editor/types'
import { leadName } from '@/features/crm/format'

export function CallPopup({
  item,
  data,
  send,
}: {
  item: Interaction
  data: Workspace
  send: Send
}) {
  const [error, setError] = useState(''),
    [elapsed, setElapsed] = useState(0),
    [busy, setBusy] = useState(false)
  const ringing = item.status === 'Ringing'
  useEffect(() => {
    if (ringing) return
    const start = Date.now()
    const interval = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000)
    return () => clearInterval(interval)
  }, [ringing])
  async function update(status: 'Missed' | 'Connected' | 'Completed') {
    setBusy(true)
    try {
      await send({ action: 'call', status, id: item.id, seconds: elapsed })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      title={ringing ? 'Incoming demo call' : 'Demo call in progress'}
      close={() => {
        if (!busy) void update(ringing ? 'Missed' : 'Completed')
      }}
    >
      <div className="callcard">
        <span className="phonebubble">
          <Phone />
        </span>
        <h2>{data.enquiries.find((e) => e.id === item.lead)?.guardian}</h2>
        <p>
          +91 {item.destination} · {item.provider}
        </p>
        <small>
          {leadName(data, item.lead)} · {item.direction}
        </small>
        {!ringing && (
          <strong>
            {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}
          </strong>
        )}
        <p>
          {item.subject === 'Record'
            ? 'A short test tone will be saved as the demo recording.'
            : 'Recording is off.'}
        </p>
        {error && <div role="alert">{error}</div>}
        <div className="flex">
          <Button
            className="hangup"
            disabled={busy}
            onClick={() => update(ringing ? 'Missed' : 'Completed')}
          >
            <PhoneOff size={16} />
            {ringing ? 'Decline' : 'End call'}
          </Button>
          {ringing && (
            <Button disabled={busy} onClick={() => update('Connected')}>
              Answer
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  )
}
