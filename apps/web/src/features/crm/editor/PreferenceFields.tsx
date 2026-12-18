import type { EditorModel } from '@/features/crm/editor/useEditor'

export function PreferenceFields({ model }: { model: EditorModel }) {
  const { pref, check } = model
  return (
    <>
      {pref && (
        <>
          <strong className="full">
            {pref.provider} ·{pref.live ? 'Provider credentials configured' : 'No live credentials'}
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
            Credentials are managed on the server. The demo only simulates delivery.
          </p>
        </>
      )}
    </>
  )
}
