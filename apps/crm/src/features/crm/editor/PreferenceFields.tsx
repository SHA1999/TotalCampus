import { connectorFields, type Provider } from '@campus/contracts'
import { useState } from 'react'
import { Checkbox } from '@campus/ui'
import type { EditorModel } from './useEditor'

// Where a school finds its account details, and what each web address of ours is for.
const guides: Record<Provider, { site: string; about: string; hook?: string; hookFor?: string }> = {
  Gmail: {
    site: 'console.cloud.google.com',
    about: 'Create an OAuth client, then a refresh token for the mailbox that sends.',
  },
  Outlook: {
    site: 'entra.microsoft.com',
    about: 'Register an app, then create a refresh token for the mailbox that sends.',
  },
  Twilio: {
    site: 'console.twilio.com',
    about: 'The caller ID is your Twilio number. The agent phone rings first for each call.',
    hook: '/incoming',
    hookFor: 'For incoming calls, set this as the voice address of your number',
  },
  Exotel: {
    site: 'my.exotel.com',
    about:
      'The caller ID is your ExoPhone. The agent phone rings first for each call. Choose any long text as the callback secret.',
  },
  MSG91: {
    site: 'control.msg91.com',
    about: 'After saving, choose MSG91 in the Messaging tab to start sending SMS.',
    hook: '',
    hookFor:
      'For delivery reports, add a webhook to this address with the secret in an x-report-secret header',
  },
  WhatsApp: {
    site: 'developers.facebook.com',
    about: 'Open your app, then WhatsApp. Choose any text as the webhook verify token.',
    hook: '',
    hookFor: 'For replies from families, set this as the webhook address',
  },
}
const examples: Record<string, string> = { version: 'v23.0', language: 'en', region: 'in' }

export function PreferenceFields({ model }: { model: EditorModel }) {
  const { pref, check, data } = model
  const [replace, setReplace] = useState(false)
  if (!pref) return null
  const { provider, configured, canConfigure } = pref
  const guide = guides[provider]
  const hook = window.location.origin + '/api/hooks/' + data.school + '/' + provider
  const adding = canConfigure && !configured
  return (
    <>
      <strong className="full">
        {provider} ·{' '}
        {pref.live
          ? 'Account saved'
          : configured
            ? 'Saved, but sending is switched off on this server'
            : 'Not set up'}
      </strong>
      {/* Adding an account turns its connector on. */}
      {adding ? (
        <>
          <input type="hidden" name="enabled" value="on" />
          <input type="hidden" name="replaceAccount" value="on" />
        </>
      ) : (
        check('enabled', 'Turn on ' + provider, pref.enabled)
      )}
      {!canConfigure && (
        <>
          <p className="full muted">
            {data.crm.staffOnly
              ? data.permissions.schoolAdmin
                ? 'Accounts cannot be saved right now. Contact the team that looks after your system.'
                : 'Only a school administrator can add or replace the account.'
              : 'The demo sends nothing and keeps no account. A real school adds its own here.'}
          </p>
          <small className="full">
            Account details needed: {Object.values(connectorFields[provider]).join(', ')}
          </small>
        </>
      )}
      {canConfigure && configured && (
        <label className="check full">
          <Checkbox
            name="replaceAccount"
            checked={replace}
            onCheckedChange={(on) => setReplace(on === true)}
          />
          Replace the account details
        </label>
      )}
      {(adding || replace) && (
        <>
          <p className="full muted">
            Get these from{' '}
            <a
              className="text-action"
              href={'https://' + guide.site}
              target="_blank"
              rel="noopener noreferrer"
            >
              {guide.site}
            </a>
            . {guide.about} They are encrypted, and nobody can read them here again.
          </p>
          {Object.entries(connectorFields[provider]).map(([key, label]) => (
            <label key={key} className={key === 'callback' ? 'full' : ''}>
              {label}
              <input
                name={'account.' + key}
                type={
                  /secret|token|key$/i.test(key) ? 'password' : key === 'callback' ? 'url' : 'text'
                }
                required
                autoComplete="new-password"
                placeholder={examples[key]}
                defaultValue={key === 'callback' ? hook : undefined}
              />
            </label>
          ))}
        </>
      )}
      {['Exotel', 'Twilio'].includes(provider) && (
        <label className="full">
          Keep new recordings for (days)
          <input
            required
            type="number"
            min="1"
            max="365"
            name="retention"
            defaultValue={pref.retention}
          />
        </label>
      )}
      {guide.hookFor && (
        <small className="full">
          {guide.hookFor}: <span className="hook-address">{hook + guide.hook}</span>
        </small>
      )}
    </>
  )
}
