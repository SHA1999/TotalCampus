import { Checkbox } from '@campus/ui'
import { roles } from '@campus/contracts'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import type { EditorModel } from './useEditor'

export function StaffFields({ model }: { model: EditorModel }) {
  const { kind, staff, check } = model
  const { sso, data } = useWorkspace()
  const { branches } = data
  return (
    <>
      {kind === 'staff' && (
        <>
          <label>
            Full name
            <input required name="name" defaultValue={staff?.name} />
          </label>
          <label>
            Username
            <input
              required
              name="login"
              pattern="[a-z][a-z0-9_\-]{1,39}"
              maxLength={40}
              autoCapitalize="none"
              spellCheck={false}
              data-pattern-message={
                'Username must be 2 to 40 characters: small letters, numbers, - or _, starting with a letter. ' +
                (sso
                  ? `Leave out @ and what follows. The school is added for you, as in asha@${data.school}.`
                  : 'It cannot contain @ or spaces.')
              }
              readOnly={!!staff}
              defaultValue={staff?.login}
            />
            <small>
              {sso
                ? `Such as asha. They sign in as asha@${data.school}.`
                : 'Such as asha or asha_rao.'}
            </small>
          </label>
          <fieldset className="full role-grid">
            <legend>App roles</legend>
            {roles
              .filter((r) => r !== 'Counsellor')
              .map((r) => (
                <label key={r} className="check">
                  <Checkbox
                    name="roles"
                    value={r}
                    defaultChecked={
                      staff
                        ? staff.profiles?.some(
                            (x) => x === r || (r === 'CRM Manager' && x === 'Counsellor'),
                          )
                        : r === 'CRM User'
                    }
                  />
                  {r === 'Admin' ? 'School admin · all apps' : r === 'Viewer' ? 'CRM Viewer' : r}
                </label>
              ))}
          </fieldset>
          {branches.length > 1 && (
            <fieldset className="full role-grid">
              <legend>Branches</legend>
              {branches.map((b) => (
                <label key={b.id} className="check">
                  <Checkbox
                    name="branches"
                    value={b.id}
                    defaultChecked={staff?.branches?.includes(b.id) ?? false}
                  />
                  {b.name}
                </label>
              ))}
              <small className="full">
                Tick where they work, and they see only those branches’ leads, admissions and
                students. With none ticked they see every branch. School admins always do.
              </small>
            </fieldset>
          )}
          <label>
            {staff ? 'Reset password (optional)' : 'Password'}
            {sso && <small>Temporary. They choose their own when they next sign in.</small>}
            <input
              autoComplete="new-password"
              name="password"
              required={!staff}
              minLength={12}
              placeholder="12 characters minimum"
              type="password"
            />
          </label>
          {check('active', 'Active account', staff?.active ?? true)}
        </>
      )}
    </>
  )
}
