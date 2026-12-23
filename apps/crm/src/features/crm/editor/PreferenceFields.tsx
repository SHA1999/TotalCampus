import { connectorFields } from '@campus/contracts'
import { useState } from 'react'
import { Checkbox } from '@campus/ui'
import type { EditorModel } from './useEditor'

export function PreferenceFields({ model }: { model: EditorModel }) {
  const { pref, check, data } = model
  const [replace, setReplace] = useState(false)
  return (
    <>
      {pref && (
        <>
          <strong className="full">
            {pref.provider} ·{' '}
            {pref.live
              ? 'Live delivery enabled'
              : pref.configured
                ? 'Saved · TC_LIVE is off'
                : 'No live credentials'}
          </strong>
          {check('enabled', 'Enable connector', pref.enabled)}
          {['Exotel', 'Twilio'].includes(pref.provider) && (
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
          <p className="full muted">
            {!data.crm.staffOnly
              ? 'Demo delivery stays local. To enter credentials, run in staff mode with TC_CONNECTOR_KEY.'
              : !data.permissions.schoolAdmin
                ? 'Only a school administrator can replace credentials.'
                : !pref.canConfigure
                  ? 'Set TC_CONNECTOR_KEY on the server to configure accounts.'
                  : 'Use TC_LIVE=1 on the API and worker to enable live delivery. Saved secrets are never displayed.'}
          </p>
          {pref.canConfigure ? (
            <label className="check full">
              <Checkbox
                name="replaceAccount"
                checked={replace}
                onCheckedChange={(on) => setReplace(on === true)}
              />
              {pref.configured ? 'Replace credentials' : 'Set up account'}
            </label>
          ) : (
            <small className="full">
              Required account details · {Object.values(connectorFields[pref.provider]).join(', ')}
            </small>
          )}
          {replace &&
            Object.entries(connectorFields[pref.provider]).map(([key, label]) => (
              <label key={key} className={key === 'callback' ? 'full' : ''}>
                {label}
                <input
                  name={'account.' + key}
                  type={
                    /secret|token|key$/i.test(key)
                      ? 'password'
                      : key === 'callback'
                        ? 'url'
                        : 'text'
                  }
                  required
                  autoComplete="new-password"
                  placeholder={
                    key === 'callback'
                      ? 'https://your-host/api/hooks/' + data.school + '/' + pref.provider
                      : undefined
                  }
                />
              </label>
            ))}
          {pref.provider === 'WhatsApp' && (
            <small className="full">Webhook path · /api/hooks/{data.school}/WhatsApp</small>
          )}
          {pref.provider === 'MSG91' && (
            <small className="full">
              Delivery reports · POST to /api/hooks/{data.school}/MSG91 with the report secret in an
              x-report-secret header. Choose MSG91 under Messaging to start sending.
            </small>
          )}
          {pref.provider === 'Twilio' && (
            <small className="full">
              Incoming voice path · /api/hooks/{data.school}/Twilio/incoming
            </small>
          )}
        </>
      )}
    </>
  )
}
