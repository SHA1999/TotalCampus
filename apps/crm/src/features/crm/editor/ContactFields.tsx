import { Select } from '@campus/ui'
import type { EditorModel } from './useEditor'

export function ContactFields({ model }: { model: EditorModel }) {
  const { kind, crm, person, org, agents, check } = model
  return (
    <>
      {kind === 'org' && (
        <>
          <label className="full">
            Organisation name
            <input name="name" required defaultValue={org?.name} />
          </label>
          <label>
            City
            <input name="city" defaultValue={org?.city} />
          </label>
          <label>
            Website
            <input type="url" placeholder="https://" name="website" defaultValue={org?.website} />
          </label>
        </>
      )}
      {kind === 'contact' && (
        <>
          <label>
            Contact name
            <input required name="name" readOnly={!!person?.lead} defaultValue={person?.name} />
          </label>
          <label>
            Mobile number
            <input
              name="phone"
              readOnly={!!person?.lead}
              pattern="[6-9][0-9]{9}"
              data-pattern-message="Enter a 10-digit mobile number that starts with 6, 7, 8 or 9."
              defaultValue={person?.phone}
            />
          </label>
          {person?.lead && (
            <small className="full muted">Update the guardian name and phone in Leads.</small>
          )}
          <label className="full">
            Email address
            <input
              type="email"
              required={!!person?.lead && !person.phone}
              name="email"
              defaultValue={person?.email}
            />
          </label>
          <label>
            Organisation
            <Select
              name="org"
              defaultValue={person?.org || ''}
              options={[
                { value: '', label: 'None' },
                ...crm.orgs.map((x) => ({ value: x.id, label: x.name })),
              ]}
            />
          </label>
          {agents}
          {crm.fields.map((field) => (
            <label key={field}>
              {field}
              <input
                maxLength={140}
                name={'cf-' + field}
                defaultValue={person?.fields[field] || ''}
              />
            </label>
          ))}
          {(!person?.lead || person.phone) && (
            <>
              {check('opted', 'Guardian opted in to WhatsApp', person?.opted)}
              {check('smsOpted', 'Guardian agreed to SMS messages', person?.smsOpted)}
              {check('consent', 'Guardian consented to call recording', person?.consent)}
            </>
          )}
        </>
      )}
    </>
  )
}
