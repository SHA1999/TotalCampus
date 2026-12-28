'use client'
import type { FullPayDetails, PayDetailsCommand } from '@campus/contracts'
import { payNumbers } from '@campus/contracts'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog } from '@campus/workspace/features/forms/shared'

export function PayDetailsDialog({
  id,
  name,
  old,
  close,
  done,
}: {
  id: string
  name: string
  old: FullPayDetails
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  // Browsers must not remember or suggest these.
  const box = { autoComplete: 'off', spellCheck: false, maxLength: 40 }
  return (
    <ActionDialog
      title={'Bank and tax numbers of ' + name}
      action="Save numbers"
      size="wide"
      close={close}
      submit={async (form) => {
        const text = (field: string) => String(form.get(field) ?? '')
        const plain = (field: keyof typeof payNumbers, value = text(field)) => {
          const read = payNumbers[field].safeParse(value)
          if (!read.success) throw new Error(read.error.issues[0].message)
          return read.data
        }
        const account = plain('account')
        if (account !== old.account && account !== plain('account', text('again')))
          throw new Error('The two account numbers are not the same. Type them again.')
        const body = {
          holder: text('holder'),
          account,
          ifsc: plain('ifsc'),
          pan: plain('pan'),
          uan: plain('uan'),
          esi: plain('esi'),
          version: old.version,
        } satisfies PayDetailsCommand
        await request(`hrms/staff/${id}/pay-details`, token, body)
        done()
      }}
    >
      <label>
        Account holder
        <input name="holder" {...box} maxLength={80} defaultValue={old.holder} />
      </label>
      <label>
        IFSC
        <input name="ifsc" {...box} placeholder="HDFC0001234" defaultValue={old.ifsc} />
      </label>
      <label>
        Bank account number
        <input name="account" {...box} inputMode="numeric" defaultValue={old.account} />
      </label>
      <label>
        Bank account number again
        <input name="again" {...box} inputMode="numeric" />
        <small>Only when the account number changes.</small>
      </label>
      <label>
        PAN
        <input name="pan" {...box} placeholder="ABCPD1234E" defaultValue={old.pan} />
      </label>
      <label>
        UAN (PF)
        <input name="uan" {...box} inputMode="numeric" defaultValue={old.uan} />
        <small>12 digits.</small>
      </label>
      <label>
        ESI number
        <input name="esi" {...box} inputMode="numeric" defaultValue={old.esi} />
        <small>10 digits. Leave it empty when ESI does not apply.</small>
      </label>
    </ActionDialog>
  )
}
