import { roles } from '@campus/contracts'
import type { EditorModel } from '@/features/crm/editor/useEditor'

export function StaffFields({ model }: { model: EditorModel }) {
  const { kind, staff, options, check } = model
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
              readOnly={!!staff}
              defaultValue={staff?.login}
            />
          </label>
          <label>
            Role
            <select name="role" defaultValue={staff?.role || 'Counsellor'}>
              {options(roles)}
            </select>
          </label>
          <label>
            {staff ? 'Reset password (optional)' : 'Password'}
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
