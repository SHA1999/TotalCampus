import { useState } from 'react'
import { Button, useConfirmation, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useWork } from '@campus/workspace/lib/useWork'
import { classList, classNumbers } from '@campus/contracts'
import type { CRMModel } from './useCRM'

// Where new leads come from without staff typing them in: the public form, ad webhooks and unknown numbers.
export function CaptureTab({ model }: { model: CRMModel }) {
  const { crm, admin, edit, data } = model
  const { token, refresh } = useWorkspace()
  const { ask, confirmation } = useConfirmation()
  const [key, setKey] = useState('')
  const { working, run } = useWork()
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')
  const copy = (what: string, text: string) => {
    void navigator.clipboard?.writeText(text).then(() => setCopied(what))
  }
  const origin = typeof window === 'undefined' ? '' : window.location.origin
  const form = origin + '/apply/' + data.school + '/enquire'
  const hook = (path: string) => origin + '/api/hooks/' + data.school + '/' + path
  const embed = `<iframe src="${form}?utm_source=website" title="Admission enquiry" style="width:100%;min-height:720px;border:0"></iframe>`
  const c = crm.capture
  const newKey = async () => {
    if (
      c.keySet &&
      !(await ask({
        title: 'Replace the webhook key?',
        description:
          'Google Ads, Zapier and any other site using the old key stop sending leads until you paste the new key there.',
        action: 'Replace key',
        destructive: true,
      }))
    )
      return
    setError('')
    try {
      const r = await request<{ key: string }>('crm', token, { action: 'captureKey' })
      setKey(r.key)
      await refresh()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <div className="settings-stack">
      <section className="panel stack capture">
        <div className="entry">
          <div className="cell">
            <h3>Public enquiry form</h3>
            <small>
              {c.open
                ? 'Open for ' +
                  (c.grades.length === classNumbers.length ? 'all classes' : classList(c.grades))
                : 'Closed. Families who open the link see a closed message.'}
            </small>
          </div>
          <div className="entry-actions">
            <span className={'badge ' + (c.open ? 's4' : 's3')}>{c.open ? 'Open' : 'Closed'}</span>
            {admin && edit({ kind: 'capture' }, 'Change')}
          </div>
        </div>
        <label>
          Link to share or put behind ads
          <input readOnly value={form} onFocus={(e) => e.currentTarget.select()} />
        </label>
        <label>
          Code to place the form on the school website
          <textarea readOnly rows={3} value={embed} onFocus={(e) => e.currentTarget.select()} />
        </label>
        <div className="capture-copy">
          <Button type="button" variant="secondary" onClick={() => copy('link', form)}>
            {copied === 'link' ? 'Link copied' : 'Copy link'}
          </Button>
          <Button type="button" variant="secondary" onClick={() => copy('code', embed)}>
            {copied === 'code' ? 'Code copied' : 'Copy website code'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => window.open(form, '_blank', 'noopener')}
          >
            Open the form
          </Button>
        </div>
        <small className="muted">
          Add utm_source, utm_medium and utm_campaign to the link and each lead records them, so
          reports can show which ad brought the family in.
        </small>
      </section>
      <section className="panel stack capture">
        <div className="entry">
          <div className="cell">
            <h3>Ad lead webhooks</h3>
            <small>
              {c.keySet
                ? 'A key is set. It was shown once when it was made.'
                : 'Make a key before connecting Google Ads or another site.'}
            </small>
          </div>
          {admin && (
            <Button
              variant="secondary"
              disabled={!!working}
              onClick={() => void run('key', newKey)}
            >
              {working ? <Working>Making a key…</Working> : c.keySet ? 'Replace key' : 'Make key'}
            </Button>
          )}
        </div>
        {key && (
          <div className="capture-key" role="status">
            <label>
              New key. Copy it now, it is not shown again.
              <input readOnly value={key} onFocus={(e) => e.currentTarget.select()} />
            </label>
          </div>
        )}
        {error && <div role="alert">{error}</div>}
        <dl className="capture-hooks">
          <dt>Google Ads lead forms</dt>
          <dd>
            <code>{hook('google-ads')}</code>
            <small>Paste this URL and the key into the lead form’s webhook settings.</small>
          </dd>
          <dt>Facebook and Instagram lead ads</dt>
          <dd>
            <code>{hook('Facebook')}</code>
            <small>
              Uses the WhatsApp connector’s Meta app. Subscribe the school’s page to the leadgen
              field and give the token the leads_retrieval permission.
            </small>
          </dd>
          <dt>Other sites, Zapier or Make</dt>
          <dd>
            <code>{hook('leads')}</code>
            <small>
              Send JSON with name, phone, email, class, student_name and source, and the key in an
              x-lead-key header.
            </small>
          </dd>
        </dl>
      </section>
      <p className="crm-hint">
        Calls and WhatsApp messages from numbers the CRM has not seen become new leads by
        themselves, so a missed call is never lost. A family that already has an open lead is not
        added twice: its counsellor gets an alert instead.
      </p>
      {confirmation}
    </div>
  )
}
