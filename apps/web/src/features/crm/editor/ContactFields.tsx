import type { EditorModel } from '@/features/crm/editor/useEditor'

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
              required
              name="phone"
              readOnly={!!person?.lead}
              pattern="[6-9][0-9]{9}"
              defaultValue={person?.phone}
            />
          </label>
          {person?.lead && (
            <small className="full muted">Update the guardian name and phone in Admissions.</small>
          )}
          <label className="full">
            Email address
            <input type="email" name="email" defaultValue={person?.email} />
          </label>
          <label>
            Organisation
            <select name="org" defaultValue={person?.org || ''}>
              <option value="">None</option>
              {crm.orgs.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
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
          {check('opted', 'Guardian opted in to WhatsApp', person?.opted)}
          {check('consent', 'Guardian consented to call recording', person?.consent)}
        </>
      )}
    </>
  )
}
