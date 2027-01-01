'use client'
import { useState } from 'react'
import {
  notificationChannels,
  notificationEvents,
  notificationFacts,
  type Delivery,
  type DeliveryStatus,
  type NotificationCentre,
  type NotificationTemplate,
  type TemplateCommand,
} from '@campus/contracts'
import { Checkbox, Tabs } from '@campus/ui'
import { request } from '@campus/api-client'
import { useFollow } from '@campus/workspace/lib/useFollow'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { ActionDialog, useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { when } from '@campus/workspace/lib/format'

const tones: Record<DeliveryStatus, string> = {
  Delivered: 's4',
  Read: 's4',
  Sent: 's4',
  Queued: 's1',
  Sending: 's1',
  Skipped: 's0',
  'Opted out': 's0',
  Review: 's3',
  Failed: 's2',
  Blocked: 's2',
}
const attention = (d: Delivery) => ['Review', 'Blocked', 'Failed'].includes(d.status)

export function NotificationsPage() {
  const { data, error, reload } = useReport<NotificationCentre>('erp/notifications')
  const [view, setView] = useState('Templates')
  const [editing, setEditing] = useState<NotificationTemplate>()
  const { setNotice, toast } = useNotice()
  // Alerts leave in the background, so the log is watched while new ones are on their way.
  const leaving = !!data?.log.some(
    (d) =>
      (d.status === 'Queued' || d.status === 'Sending') &&
      Date.now() - Date.parse(d.created) < 120000,
  )
  useFollow(leaving && view !== 'Templates', reload)
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="notifications" />
    )
  const review = data.log.filter(attention)
  const missing = notificationChannels.filter(
    (c) =>
      c !== 'In-app' &&
      // Phone alerts are set up once for the app, not by a school.
      c !== 'Phone' &&
      !data.connected.includes(c) &&
      data.templates.some((t) => t.channel === c && t.enabled),
  )
  return (
    <div className="finance-page">
      <header className="heading">
        <div>
          <h1>Notifications</h1>
          <p>
            Families hear about absences, leave, fees, results, notices, replies and the school bus
            in the portal and on their phones, and by email, SMS or WhatsApp where you turn those
            on.
          </p>
        </div>
      </header>
      {error && <div role="alert">{error}</div>}
      {missing.length > 0 && (
        <p className="banner" role="note">
          {missing.join(', ')} {missing.length > 1 ? 'are' : 'is'} turned on but is not ready to
          send. Those alerts are logged as skipped until an administrator connects it and turns it
          on in CRM settings, under Messaging.
        </p>
      )}
      <section className="panel" aria-label={view}>
        <div className="toolbar">
          <Tabs
            values={['Templates', 'Delivery log', 'Needs review']}
            value={view}
            select={setView}
          />
        </div>
        {view === 'Templates' ? (
          <div className="table-wrap finance-table left-table">
            <table>
              <thead>
                <tr>
                  <th>Event</th>
                  {notificationChannels.map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {notificationEvents.map((event) => (
                  <tr key={event}>
                    <td className="wrap">
                      <strong>{event}</strong>
                    </td>
                    {notificationChannels.map((channel) => {
                      const t = data.templates.find(
                        (x) => x.event === event && x.channel === channel,
                      )!
                      const state = (t.enabled ? 'On' : 'Off') + (t.custom ? ' · edited' : '')
                      return (
                        <td key={channel} data-label={channel}>
                          <button
                            className="text-action"
                            aria-label={`${state}, edit ${event} by ${channel}`}
                            onClick={() => setEditing(t)}
                          >
                            {state}
                          </button>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <DeliveryLog rows={view === 'Delivery log' ? data.log : review} />
        )}
      </section>
      {editing && (
        <TemplateDialog
          template={editing}
          msg91={data.smsProvider === 'MSG91'}
          close={() => setEditing(undefined)}
          done={() => {
            setEditing(undefined)
            setNotice('Template saved')
            void reload()
          }}
        />
      )}
      {toast}
    </div>
  )
}

function DeliveryLog({ rows }: { rows: Delivery[] }) {
  if (!rows.length) return <p className="finance-empty">Nothing to show yet.</p>
  return (
    <div className="table-wrap finance-table left-table">
      <table>
        <thead>
          <tr>
            <th>Alert</th>
            <th>To</th>
            <th>Channel</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => (
            <tr key={d.id}>
              <td className="wrap">
                <strong>{d.subject}</strong>
                <small>
                  {d.event} · {when(d.created)}
                </small>
              </td>
              <td data-label="To" className="wrap">
                <span>
                  {d.guardian}
                  <small>
                    {d.student}
                    {d.destination && ' · ' + d.destination}
                  </small>
                </span>
              </td>
              <td data-label="Channel">{d.channel}</td>
              <td data-label="Status" className="wrap">
                <span>
                  <span className={'badge ' + tones[d.status]}>
                    <i />
                    {d.status}
                  </span>
                  {d.detail && <small>{d.detail}</small>}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function TemplateDialog({
  template,
  msg91,
  close,
  done,
}: {
  msg91: boolean
  template: NotificationTemplate
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const sms = template.channel === 'SMS'
  const phone = template.channel === 'Phone'
  return (
    <ActionDialog
      title={`${template.event} by ${template.channel}`}
      action="Save template"
      close={close}
      submit={async (form) => {
        const body = {
          event: template.event,
          channel: template.channel,
          enabled: form.get('enabled') === 'on',
          subject: String(form.get('subject') ?? template.subject),
          body: String(form.get('body') ?? template.body),
          providerTemplate: String(form.get('providerTemplate') ?? '').trim(),
          version: template.version,
        } satisfies TemplateCommand
        await request('erp/notifications/templates', token, body)
        done()
      }}
    >
      <label className="full check">
        <Checkbox name="enabled" defaultChecked={template.enabled} />
        Send this alert to families
      </label>
      {phone ? (
        <p className="full muted">
          Phones show “{template.subject}” and the name of the school. Anyone can read a locked
          screen, so these words are the same in every school.
        </p>
      ) : (
        <>
          <label className="full">
            {template.channel === 'Email' ? 'Subject' : 'Title'}
            <input
              name="subject"
              required
              minLength={3}
              maxLength={120}
              defaultValue={template.subject}
            />
          </label>
          <label className="full">
            Message
            <textarea
              name="body"
              required
              minLength={3}
              maxLength={sms ? 320 : 1000}
              rows={5}
              defaultValue={template.body}
            />
          </label>
          <p className="full muted">
            Placeholders: {notificationFacts[template.event].map((f) => `{${f}}`).join(', ')}.
            {sms && ' Keep an SMS to 320 characters.'}
            {template.channel === 'WhatsApp' &&
              ' Without an approved template, WhatsApp delivers only within 24 hours of the family’s last message.'}
          </p>
        </>
      )}
      {(sms || template.channel === 'WhatsApp') && (
        <label className="full">
          {sms ? 'MSG91 template ID' : 'WhatsApp template name'}
          <input
            name="providerTemplate"
            maxLength={100}
            pattern="[A-Za-z0-9_\-]*"
            data-pattern-message="A template name has only letters, numbers, - and _."
            defaultValue={template.providerTemplate}
          />
          {msg91 && sms && <small className="muted">MSG91 sends only approved templates.</small>}
        </label>
      )}
    </ActionDialog>
  )
}
