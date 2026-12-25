'use client'
import { useState } from 'react'
import type { RepeatedGuardian } from '@campus/contracts'
import { Button, Dialog } from '@campus/ui'
import { request } from '@campus/api-client'
import './families.css'

// Parents who were added again with each child. Joining gives one record, one sign-in and one list of children.
export function RepeatedParents({
  groups,
  token,
  close,
  joined,
}: {
  groups: RepeatedGuardian[]
  token: string
  close: () => void
  joined: (name: string) => Promise<void> | void
}) {
  const [saving, setSaving] = useState('')
  const [error, setError] = useState('')
  const join = async (group: RepeatedGuardian) => {
    const [keep, ...others] = group.records
    setSaving(keep.id)
    setError('')
    try {
      await request('erp/guardians/join', token, {
        keep: keep.id,
        join: others.map((r) => r.id),
      })
      await joined(keep.name)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving('')
    }
  }
  return (
    <Dialog title="Repeated parents" close={() => !saving && close()}>
      <div className="repeated-parents">
        <p>
          These parents have more than one record with the same mobile number and name. Join them,
          and all their children are under one parent. This cannot be undone.
        </p>
        {error && <div role="alert">{error}</div>}
        {groups.map((group) => {
          const [keep] = group.records
          return (
            <article key={keep.id} aria-label={keep.name}>
              <p>
                <b>{keep.name}</b> · {group.phone}
              </p>
              <ul>
                {group.records.map((r, i) => (
                  <li key={r.id}>
                    {r.name}: {r.students.join(', ') || 'no children'}{' '}
                    <small>
                      {[i === 0 && 'this record stays', r.login && 'has a sign-in']
                        .filter(Boolean)
                        .join(', ')}
                    </small>
                  </li>
                ))}
              </ul>
              {group.records.filter((r) => r.login).length > 1 && (
                <small>
                  Only one sign-in stays. It opens with the same mobile number and shows every
                  child.
                </small>
              )}
              <Button
                variant="secondary"
                disabled={!!saving}
                aria-label={'Join the records of ' + keep.name}
                onClick={() => void join(group)}
              >
                {saving === keep.id ? 'Joining…' : `Join ${group.records.length} records`}
              </Button>
            </article>
          )
        })}
        {!groups.length && <p>No parent is in the records twice.</p>}
      </div>
      <footer>
        <Button variant="secondary" disabled={!!saving} onClick={close}>
          Done
        </Button>
      </footer>
    </Dialog>
  )
}
