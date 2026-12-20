import { useConfirmation } from '@campus/ui'
import { useState, type FormEvent } from 'react'
import { channels } from '@campus/contracts'
import { Props } from './types'
import { mailProvider } from '../format'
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
  const [channel, change] = useState<(typeof channels)[number]>(initial || 'Email'),
    [body, setBody] = useState(''),
    [subject, setSubject] = useState(''),
    [provider, setProvider] = useState<'Twilio' | 'Exotel'>('Exotel')
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const [inbound, setInbound] = useState(false)
  const note = channel === 'Note',
    call = channel === 'Call',
    email = channel === 'Email'
  const connector = note ? 'Internal' : call ? provider : email ? mailProvider(crm) : 'WhatsApp'
  const enabled = crm.connections.find((p) => p.provider === connector)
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
        setSubject('')
        setBody('')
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
    enabled,
    live,
    swap,
    fill,
    submit,
  }
}
