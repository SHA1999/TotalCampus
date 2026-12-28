'use client'
import dynamic from 'next/dynamic'
import { useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import type { StaffMove, StaffProfile } from '@campus/contracts'
import { Button, useConfirmation } from '@campus/ui'
import { request } from '@campus/api-client'
import { useBranches } from '@campus/workspace/features/branches/Branches'
import { LoadingOverlay } from '@campus/workspace/layouts/Loading'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { pretty } from '@campus/workspace/lib/format'
import { useWork } from '@campus/workspace/lib/useWork'

const MoveDialog = dynamic(() => import('./MoveDialog').then((m) => m.MoveDialog), {
  loading: () => <LoadingOverlay />,
})

export function MoveList({
  moves,
  action,
}: {
  moves: StaffMove[]
  action?: (move: StaffMove) => React.ReactNode
}) {
  const { several } = useBranches()
  const changes = (m: StaffMove) =>
    [
      [m.fromRole, m.toRole],
      [m.fromDepartment, m.toDepartment],
      ...(several ? [[m.fromBranch ?? 'Whole school', m.toBranch ?? 'Whole school']] : []),
    ].filter(([from, to]) => from !== to)
  return (
    <ul className="staff-list">
      {moves.map((move) => (
        <li key={move.id}>
          <div>
            <strong>{move.kind}</strong> on {pretty(move.effective, true)}
            {changes(move).map(([from, to]) => (
              <small key={from + to}>
                {from} to {to}
              </small>
            ))}
            {move.note && <small>{move.note}</small>}
          </div>
          {action && <div className="staff-list-actions">{action(move)}</div>}
        </li>
      ))}
    </ul>
  )
}

export function MovesPanel({
  data,
  edit,
  saved,
}: {
  data: StaffProfile
  edit: boolean
  saved: () => void
}) {
  const { token } = useWorkspace()
  const { working, run } = useWork()
  const { ask, confirmation } = useConfirmation()
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const { moves } = data.records
  async function remove(move: StaffMove) {
    const sure = await ask({
      title: 'Remove this entry?',
      description:
        'Only the entry in the history goes. The role, department and branch stay as they are now.',
      action: 'Remove entry',
      destructive: true,
    })
    if (!sure) return
    await run(move.id, async () => {
      setError('')
      try {
        await request(`hrms/staff/${data.employee.id}/moves/${move.id}/remove`, token, {})
        saved()
      } catch (err) {
        setError((err as Error).message)
      }
    })
  }
  return (
    <section className="panel" aria-labelledby="staff-moves">
      <div className="finance-heading">
        <h2 id="staff-moves">Promotions and transfers</h2>
        {edit && (
          <Button variant="secondary" onClick={() => setAdding(true)}>
            <ArrowUpRight size={14} /> Promote or transfer
          </Button>
        )}
      </div>
      {error && <div role="alert">{error}</div>}
      {moves.length ? (
        <MoveList
          moves={moves}
          action={
            edit
              ? (move) => (
                  <button
                    className="text-action"
                    aria-label={`Remove ${move.kind.toLowerCase()} on ${pretty(move.effective, true)}`}
                    disabled={!!working}
                    onClick={() => void remove(move)}
                  >
                    {working === move.id ? 'Removing…' : 'Remove'}
                  </button>
                )
              : undefined
          }
        />
      ) : (
        <p className="staff-account">No promotion or transfer recorded.</p>
      )}
      {adding && (
        <MoveDialog
          data={data}
          close={() => setAdding(false)}
          done={() => {
            setAdding(false)
            saved()
          }}
        />
      )}
      {confirmation}
    </section>
  )
}
