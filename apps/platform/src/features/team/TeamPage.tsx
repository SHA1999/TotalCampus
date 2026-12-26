'use client'
import { useState } from 'react'
import { Plus } from 'lucide-react'
import { platformRoles, type PlatformOperator, type PlatformRole } from '@campus/contracts'
import { Button, Checkbox, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { ActionDialog, useNotice } from '@campus/workspace/features/forms/shared'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useQuery } from '@campus/workspace/lib/useQuery'
import { when } from '@campus/workspace/lib/format'
import { count, Loading } from '../shared/Shared'
import '../shared/owner.css'

const about: Record<PlatformRole, string> = {
  Owner: 'Everything, including the team, settings and closing a school.',
  Manager: 'Adds and pauses schools, changes plans and handles invoices.',
  Viewer: 'Looks at everything and changes nothing.',
}
export function TeamPage() {
  const { data: workspace, sso, version } = useWorkspace()
  const { data, error, reload } = useQuery<PlatformOperator[]>('platform/team', version)
  const [editing, setEditing] = useState<PlatformOperator | 'new'>()
  const { setNotice, toast } = useNotice()
  if (!data) return <Loading {...{ error, reload }} label="Team" />
  const owner = workspace.permissions.platform === 'Owner'
  return (
    <div className="owner">
      <header className="heading">
        <div>
          <h1>Team</h1>
          <p>The people who run CampusWeave with you. None of them can open a school’s records.</p>
        </div>
        {owner && (
          <Button onClick={() => setEditing('new')}>
            <Plus size={16} />
            Add person
          </Button>
        )}
      </header>
      {error && <div role="alert">{error}</div>}
      <section className="panel" aria-label="Team">
        <div className="table-wrap finance-table">
          <table>
            <thead>
              <tr>
                <th>Person</th>
                <th>Role</th>
                <th className="amount">Schools they look after</th>
                {!sso && <th>Two-step sign-in</th>}
                <th>Last used</th>
                <th aria-label="Change" />
              </tr>
            </thead>
            <tbody>
              {data.map((p) => (
                <tr key={p.login}>
                  <td>
                    <strong>{p.name}</strong>
                    <small>{p.login}</small>
                  </td>
                  <td data-label="Role">
                    <span
                      className={'badge ' + (!p.active ? 's5' : p.role === 'Owner' ? 's4' : 's0')}
                    >
                      {p.active ? p.role : 'No access'}
                    </span>
                  </td>
                  <td data-label="Schools they look after" className="amount">
                    {count(p.schools)}
                  </td>
                  {!sso && <td data-label="Two-step sign-in">{p.twoStep ? 'On' : 'Off'}</td>}
                  <td data-label="Last used">{p.seen ? when(p.seen) : 'Never'}</td>
                  <td>
                    {owner && (
                      <button
                        className="text-action"
                        aria-label={'Edit ' + p.name}
                        onClick={() => setEditing(p)}
                      >
                        Edit
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <dl className="owner-facts owner-roles">
        {platformRoles.map((role) => (
          <div key={role}>
            <dt>{role}</dt>
            <dd>{about[role]}</dd>
          </div>
        ))}
      </dl>
      {editing && (
        <PersonDialog
          person={editing === 'new' ? undefined : editing}
          close={() => setEditing(undefined)}
          done={() => {
            setEditing(undefined)
            setNotice('Team saved')
            void reload()
          }}
        />
      )}
      {toast}
    </div>
  )
}

function PersonDialog({
  person,
  close,
  done,
}: {
  person?: PlatformOperator
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const [role, setRole] = useState<PlatformRole>(person?.role ?? 'Viewer')
  const [active, setActive] = useState(person?.active ?? true)
  return (
    <ActionDialog
      title={person ? 'Edit ' + person.name : 'Add a person'}
      action={person ? 'Save person' : 'Add person'}
      close={close}
      submit={async (form) => {
        await request('platform/team', token, {
          login: person?.login ?? String(form.get('login')).trim(),
          name: String(form.get('name')).trim(),
          password: form.get('password'),
          role,
          active,
        })
        done()
      }}
    >
      <label>
        Name
        <input
          name="name"
          required
          minLength={2}
          maxLength={80}
          defaultValue={person?.name}
          autoComplete="off"
        />
      </label>
      {!person && (
        <label>
          Username
          <input
            name="login"
            required
            pattern="[a-z][a-z0-9_-]{1,39}"
            data-pattern-message="Use small letters, numbers, hyphens or underscores, starting with a letter."
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
          />
        </label>
      )}
      <label className="full">
        Role
        <Select
          label="Role"
          value={role}
          options={platformRoles}
          onChange={(v) => setRole(v as PlatformRole)}
        />
        <small>{about[role]}</small>
      </label>
      <label className="full">
        {person ? 'New password' : 'First password'}
        <input
          type="password"
          name="password"
          required={!person}
          minLength={12}
          maxLength={128}
          autoComplete="new-password"
        />
        <small>
          {person
            ? 'Leave empty to keep the current one.'
            : 'At least 12 characters. Ask them to change it after signing in.'}
        </small>
      </label>
      {person && (
        <label className="full owner-check">
          <Checkbox checked={active} onCheckedChange={(v) => setActive(v === true)} />
          Can sign in
        </label>
      )}
    </ActionDialog>
  )
}
