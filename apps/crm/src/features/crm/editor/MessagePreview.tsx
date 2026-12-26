import { useEffect, useState } from 'react'
import { LoaderCircle, Send } from 'lucide-react'
import {
  messageCatalogue,
  messageChannels,
  type MessageChannel,
  type MessageKind,
  type MessagePreview as Preview,
  type MessageRule,
} from '@campus/contracts'
import { request } from '@campus/api-client'
import { Button, Tabs } from '@campus/ui'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useSettled } from '@campus/workspace/lib/useQuery'
import { channelState } from '../channels'
import type { CRMData } from '../records'

type Draft = Pick<MessageRule, 'subject' | 'body' | 'smsTemplate' | 'whatsappTemplate'>

// The message with made-up details, as it looks on a family's phone, and a way to receive it yourself.
export function MessagePreview({
  crm,
  kind,
  draft,
}: {
  crm: Pick<CRMData['crm'], 'connections' | 'messaging' | 'staffOnly'>
  kind: MessageKind
  draft: Draft
}) {
  const { token } = useWorkspace()
  const { settings } = crm.messaging
  const { only } = messageCatalogue[kind]
  const channels = only ? [only] : settings.channels.length ? settings.channels : messageChannels
  const state = channelState(crm)
  const [channel, setChannel] = useState<MessageChannel>(
    channels.find((c) => state[c].ready) ?? (channels.includes('Email') ? 'Email' : channels[0]),
  )
  const [preview, setPreview] = useState<Preview>()
  const [failed, setFailed] = useState('')
  const wording = useSettled(JSON.stringify({ kind, subject: draft.subject, body: draft.body }))
  useEffect(() => {
    let current = true
    request<Preview>('crm/messages/preview', token, JSON.parse(wording), 'POST', true).then(
      (p) => {
        if (!current) return
        setPreview(p)
        setFailed('')
      },
      (e: Error) => current && setFailed(e.message),
    )
    return () => {
      current = false
    }
  }, [wording, token])

  const [to, setTo] = useState('')
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string }>()
  const sample = async () => {
    if (sending) return
    const address = to.trim()
    if (!address) {
      setResult({
        ok: false,
        text: channel === 'Email' ? 'Enter your email address.' : 'Enter your mobile number.',
      })
      return
    }
    setSending(true)
    setResult(undefined)
    try {
      await request('crm', token, { action: 'testMessage', kind, channel, to: address, draft })
      setResult({ ok: true, text: `Sent to ${address}. It can take a minute to arrive.` })
    } catch (e) {
      setResult({ ok: false, text: (e as Error).message })
    } finally {
      setSending(false)
    }
  }
  return (
    <div className="dialog-side message-side">
      <strong className="full">What the family gets</strong>
      {channels.length > 1 && (
        <Tabs
          values={channels}
          value={channel}
          select={(c) => {
            // An address does not fit a phone channel, and the other way round.
            if ((c === 'Email') !== (channel === 'Email')) setTo('')
            setChannel(c as MessageChannel)
            setResult(undefined)
          }}
        />
      )}
      <div className="full message-preview" aria-live="polite">
        {!preview ? (
          <p className="muted">{failed || 'Loading the preview…'}</p>
        ) : channel === 'Email' ? (
          <>
            <p>
              <small className="muted">Subject</small> {preview.subject}
            </p>
            {preview.html ? (
              // No scripts, and a link pressed here goes nowhere.
              <iframe
                title="Email preview"
                sandbox=""
                srcDoc={preview.html.replace('<head>', '<head><base target="_blank">')}
              />
            ) : (
              <p className="message-bubble">{preview.text}</p>
            )}
          </>
        ) : (
          <>
            <p className="message-bubble">{channel === 'SMS' ? preview.sms : preview.text}</p>
            {channel === 'SMS' && (
              <small className="muted">
                Charged as {preview.parts} SMS here. A real link is longer and can add one.
              </small>
            )}
          </>
        )}
      </div>
      {preview && failed && <p role="alert">{failed}</p>}
      <div className="full message-sample" role="group" aria-label="Send yourself a sample">
        <strong>Send yourself a sample</strong>
        {state[channel].ready ? (
          <>
            <small className="muted">
              Uses the wording on this screen, with made-up details.
              {channel !== 'Email' && ' It costs the same as a real one.'}
            </small>
            <div>
              <input
                aria-label={channel === 'Email' ? 'Your email address' : 'Your mobile number'}
                placeholder={channel === 'Email' ? 'Your email address' : 'Your mobile number'}
                inputMode={channel === 'Email' ? 'email' : 'tel'}
                autoComplete={channel === 'Email' ? 'email' : 'tel'}
                maxLength={200}
                value={to}
                onChange={(e) => {
                  setTo(e.target.value)
                  setResult(undefined)
                }}
                onKeyDown={(e) => {
                  // Enter sends the sample here. It must not save the form.
                  if (e.key !== 'Enter') return
                  e.preventDefault()
                  void sample()
                }}
              />
              <Button
                type="button"
                variant="secondary"
                disabled={sending}
                onClick={() => void sample()}
              >
                {sending ? (
                  <LoaderCircle className="spin" size={15} aria-hidden />
                ) : (
                  <Send size={15} aria-hidden />
                )}
                {sending ? 'Sending…' : 'Send'}
              </Button>
            </div>
            {result && <p role={result.ok ? 'status' : 'alert'}>{result.text}</p>}
          </>
        ) : (
          <small className="muted">
            {!crm.staffOnly
              ? 'This demo sends nothing. A school with its own accounts can send one here.'
              : channel === 'SMS' && settings.smsProvider === 'None'
                ? 'Choose an SMS service under Channels and SMS first.'
                : `Connect ${channel === 'Email' ? 'Gmail or Outlook' : channel === 'SMS' ? settings.smsProvider : 'WhatsApp'} in the Connectors tab first.`}
          </small>
        )}
      </div>
    </div>
  )
}
