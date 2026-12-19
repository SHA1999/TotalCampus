'use client'
import { Button, Dialog } from '@campus/ui'
import { request } from '@campus/api-client'
import { exactMoney } from '@campus/workspace/lib/format'
import { RecordsPage } from '@campus/workspace/features/records/RecordsPage'
import type { RecordsModel } from '@campus/workspace/features/records/useRecords'
function paymentDialog({
  busy,
  paying,
  setPaying,
  setError,
  setSaving,
  done,
  token,
}: RecordsModel) {
  const payment = async () => {
    if (!paying || busy) return
    setError('')
    setSaving(true)
    try {
      await request('students/' + paying.id + '/demo-receipt', token, {})
      done('Demo payment recorded')
    } catch (err) {
      setError((err as Error).message)
      setPaying(null)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      {paying && (
        <Dialog title="Record demo payment" close={() => setPaying(null)}>
          <div className="switcher">
            <p>
              Record {exactMoney(paying.due ?? paying.amount!)} in cash for <b>{paying.student}</b>?
              This settles the demo admission fee and posts to Accounting. No money will move.
            </p>
          </div>
          <footer>
            <Button variant="secondary" onClick={() => setPaying(null)}>
              Cancel
            </Button>
            <Button disabled={busy} onClick={payment}>
              Confirm payment
            </Button>
          </footer>
        </Dialog>
      )}
    </>
  )
}
export default function Page() {
  return <RecordsPage section="Fees" dialogs={paymentDialog} />
}
