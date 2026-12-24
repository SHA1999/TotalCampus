import { useConfirmation } from '@campus/ui'
import { useState, type FormEvent } from 'react'
import type { Interaction } from '@campus/contracts'
import { Props } from './types'
import { callProviders, mailProvider, openChannels } from '../format'
export function useComposer({
  data,
  lead,
  send,
  initial,
  setActivity,
}: {
  data: Props['data']
  lead: string
  send: Props['send']
  initial?: 'Call'
  setActivity: (show: boolean) => void
}) {
  const { ask, confirmation } = useConfirmation()
  const { crm } = data
  const e = data.enquiries.find((x) => x.id === lead)!
  const person = crm.contacts.find((c) => c.lead === lead)!
  const [chosen, change] = useState<Interaction['channel']>(initial || 'Email'),
    [body, setBody] = useState(''),
    [subject, setSubject] = useState(''),
    [picked, setProvider] = useState<'Twilio' | 'Exotel'>('Exotel')
  const channels = openChannels(crm)
  const channel = channels.includes(chosen) ? chosen : channels[0]
  const lines = callProviders(crm)
  const provider = lines.includes(picked) ? picked : (lines[0] ?? picked)
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const [inbound, setInbound] = useState(false)
  const note = channel === 'Note',
    call = channel === 'Call',
    email = channel === 'Email'
  const connector = note ? 'Internal' : call ? provider : email ? mailProvider(crm) : 'WhatsApp'
  const live = crm.staffOnly && !note
  function swap(ch: typeof channel) {
    setSubject('')
    setBody('')
    setInbound(false)
    setError('')
    change(ch)
    setActivity(false)
  }
  const fill = (s: string) =>
    s.replaceAll('{{student}}', () => e.student).replaceAll('{{guardian}}', () => e.guardian)
  async function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const record = new FormData(ev.currentTarget).has('record')
      if (
        live &&
        !(await ask({
          title: call ? 'Place live call?' : 'Send live message?',
          description:
            connector +
            ' will ' +
            (call ? 'call ' : 'send this message to ') +
            (email ? person.email : '+91 ' + person.phone) +
            '.',
          action: call ? 'Place call' : 'Send message',
        }))
      )
        return
      const ok = await send({
        action: 'interact',
        channel,
        lead,
        provider: connector,
        id: crypto.randomUUID(),
        direction: inbound ? 'Inbound' : 'Outbound',
        subject,
        body,
        record,
        live,
      })
      if (ok) {
        // What they typed while this was being sent stays.
        setSubject((now) => (now === subject ? '' : now))
        setBody((now) => (now === body ? '' : now))
        setActivity(false)
      }
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return {
    confirmation,
    send,
    lead,
    crm,
    person,
    channels,
    lines,
    channel,
    body,
    setBody,
    subject,
    setSubject,
    provider,
    setProvider,
    error,
    busy,
    inbound,
    setInbound,
    note,
    call,
    email,
    live,
    swap,
    fill,
    submit,
  }
}
