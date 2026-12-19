'use client'
import { useState } from 'react'
import type { SignInSession } from '@campus/contracts'

const stamp = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Asia/Kolkata',
})
// Dates and times in India time, such as 19 Dec 2026, 20:15.
export const when = (iso: string) => stamp.format(new Date(iso))

export function SessionTable({
  sessions,
  end,
  people = false,
}: {
  sessions: SignInSession[]
  end: (session: SignInSession) => Promise<void>
  people?: boolean
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  if (!sessions.length) return <p className="finance-empty">No open sessions.</p>
  return (
    <>
      {error && <div role="alert">{error}</div>}
      <div className="table-wrap finance-table session-table">
        <table>
          <thead>
            <tr>
              <th>{people ? 'Person' : 'Device'}</th>
              <th>Signed in with</th>
              <th>Started</th>
              <th>Last active</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {sessions.map((s) => (
              <tr key={s.id}>
                <td className="wrap">
                  <strong>{people ? s.name : s.client || 'Browser'}</strong>
                  <small>
                    {people ? s.login + ' · ' + (s.client || 'Browser') : ''}
                    {s.current && (people ? ' · ' : '') + 'This browser'}
                  </small>
                </td>
                <td data-label="Signed in with">{s.method}</td>
                <td data-label="Started">{when(s.created)}</td>
                <td data-label="Last active">{when(s.seen)}</td>
                <td>
                  {!s.current && (
                    <button
                      className="text-action"
                      disabled={busy === s.id}
                      aria-label={'End session of ' + s.name + ' on ' + (s.client || 'Browser')}
                      onClick={async () => {
                        setBusy(s.id)
                        setError('')
                        try {
                          await end(s)
                        } catch (e) {
                          setError((e as Error).message)
                        } finally {
                          setBusy('')
                        }
                      }}
                    >
                      End session
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
