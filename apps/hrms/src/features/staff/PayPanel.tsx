'use client'
import dynamic from 'next/dynamic'
import { useState } from 'react'
import { Eye, EyeOff, Pencil } from 'lucide-react'
import type { FullPayDetails, MaskedPayDetails } from '@campus/contracts'
import { Button, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { LoadingOverlay } from '@campus/workspace/layouts/Loading'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { pretty } from '@campus/workspace/lib/format'
import { useWork } from '@campus/workspace/lib/useWork'
import { PayFacts } from './PayFacts'

const PayDetailsDialog = dynamic(
  () => import('./PayDetailsDialog').then((m) => m.PayDetailsDialog),
  { loading: () => <LoadingOverlay /> },
)

// The numbers arrive masked. The full ones are asked for on purpose, and each time is logged.
export function PayPanel({
  id,
  name,
  pay,
  saved,
}: {
  id: string
  name: string
  pay: MaskedPayDetails | null
  saved: () => void
}) {
  const { token } = useWorkspace()
  const { working, run } = useWork()
  const [shown, setShown] = useState<FullPayDetails>()
  const [editing, setEditing] = useState<FullPayDetails>()
  const [error, setError] = useState('')
  const load = (key: string, use: (full: FullPayDetails) => void) =>
    run(key, async () => {
      setError('')
      try {
        use(await request<FullPayDetails>(`hrms/staff/${id}/pay-details/show`, token, {}))
      } catch (err) {
        setError((err as Error).message)
      }
    })
  return (
    <section className="panel" aria-labelledby="staff-pay">
      <div className="finance-heading">
        <h2 id="staff-pay">Bank and tax numbers</h2>
        <div className="finance-actions">
          {pay && (
            <Button
              variant="secondary"
              disabled={!!working}
              onClick={() => (shown ? setShown(undefined) : void load('show', setShown))}
            >
              {working === 'show' ? (
                <Working>Opening…</Working>
              ) : shown ? (
                <>
                  <EyeOff size={14} /> Hide numbers
                </>
              ) : (
                <>
                  <Eye size={14} /> Show numbers
                </>
              )}
            </Button>
          )}
          <Button
            variant="secondary"
            disabled={!!working}
            onClick={() => void load('edit', setEditing)}
          >
            {working === 'edit' ? (
              <Working>Opening…</Working>
            ) : (
              <>
                <Pencil size={14} /> {pay ? 'Edit numbers' : 'Add numbers'}
              </>
            )}
          </Button>
        </div>
      </div>
      {error && <div role="alert">{error}</div>}
      <PayFacts pay={shown ?? pay} />
      <p className="staff-account staff-pay-note">
        {shown?.shared && 'Another staff member is paid into the same bank account. '}
        {pay && `Last changed ${pretty(pay.updated, true)}. `}
        Stored encrypted. Showing or editing the full numbers is written in the audit log.
      </p>
      {editing && (
        <PayDetailsDialog
          id={id}
          name={name}
          old={editing}
          close={() => setEditing(undefined)}
          done={() => {
            setEditing(undefined)
            setShown(undefined)
            saved()
          }}
        />
      )}
    </section>
  )
}
