'use client'
import type { PreviousBillCommand, Supplier } from '@campus/contracts'
import { DatePicker, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { CostBranchField, costBranchOf } from '@campus/workspace/features/branches/Branches'
import { yearStart } from '@campus/workspace/lib/format'
import { ActionDialog, rupeeInput, toPaise } from '@campus/workspace/features/forms/shared'

// What the school owed a supplier before it started here.
export function PreviousBillDialog({
  suppliers,
  today,
  close,
  done,
}: {
  suppliers: Supplier[]
  today: string
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const open = suppliers.filter((s) => s.active)
  return (
    <ActionDialog
      title="Add previous dues"
      action="Add previous dues"
      close={close}
      submit={async (form, id) => {
        const text = (name: string) => String(form.get(name) ?? '')
        const body = {
          id,
          supplierId: text('supplier'),
          billNo: text('billNo'),
          amount: toPaise(form.get('amount')),
          posted: text('posted'),
          due: text('due'),
          branchId: costBranchOf(form.get('branch')),
        } satisfies PreviousBillCommand
        await request('erp/supplier-bills/previous', token, body)
        done()
      }}
    >
      <p className="full finance-copy">
        For a bill that the school had not paid when it started using CampusWeave. It is added to
        what the school owes, and does not add stock, assets or spending again.
      </p>
      <label>
        Supplier
        <Select
          name="supplier"
          label="Supplier"
          required
          placeholder="Choose a supplier"
          defaultValue={open.length === 1 ? open[0].id : undefined}
          options={open.map((s) => ({ value: s.id, label: s.name }))}
        />
      </label>
      <label>
        Supplier’s bill number
        <input name="billNo" required maxLength={40} autoComplete="off" />
      </label>
      <label className="full">
        Amount still owed (₹)
        <input {...rupeeInput} name="amount" required />
      </label>
      <CostBranchField className="full" />
      <DatePicker
        label="Balance as on"
        name="posted"
        required
        today={today}
        defaultValue={yearStart(today)}
      />
      <DatePicker
        label="Was due on"
        name="due"
        required
        today={today}
        defaultValue={yearStart(today)}
      />
    </ActionDialog>
  )
}
