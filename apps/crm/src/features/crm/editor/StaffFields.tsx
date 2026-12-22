import { Checkbox } from '@campus/ui'
import { roles } from '@campus/contracts'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import type { EditorModel } from './useEditor'

export function StaffFields({ model }: { model: EditorModel }) {
  const { kind, staff, check } = model
  const { sso } = useWorkspace()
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
              data-pattern-message="A username starts with a small letter and has only small letters, numbers, - and _."
              readOnly={!!staff}
              defaultValue={staff?.login}
            />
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
