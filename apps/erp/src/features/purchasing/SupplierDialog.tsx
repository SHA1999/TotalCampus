'use client'
import type { Supplier, SupplierCommand } from '@campus/contracts'
import { Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog } from '@campus/workspace/features/forms/shared'

export function SupplierDialog({
  supplier,
  close,
  done,
}: {
  supplier?: Supplier
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  return (
    <ActionDialog
      title={supplier ? 'Edit supplier' : 'New supplier'}
      action="Save supplier"
      close={close}
      submit={async (form, id) => {
        const text = (name: string) => String(form.get(name) ?? '')
        const body = {
          id: supplier?.id ?? id,
          name: text('name'),
          phone: text('phone'),
          email: text('email'),
          active: text('status') !== 'Inactive',
          version: supplier?.version ?? 0,
        } satisfies SupplierCommand
        await request('erp/suppliers', token, body)
        done()
      }}
    >
      <label className="full">
        Name
        <input name="name" required minLength={2} maxLength={80} defaultValue={supplier?.name} />
      </label>
      <label>
        Phone (optional)
        <input name="phone" type="tel" maxLength={20} defaultValue={supplier?.phone} />
      </label>
      <label>
        Email (optional)
        <input name="email" type="email" maxLength={120} defaultValue={supplier?.email} />
      </label>
      {supplier && (
        <label>
          Status
          <Select
            name="status"
            label="Status"
            options={['Active', 'Inactive']}
            defaultValue={supplier.active ? 'Active' : 'Inactive'}
          />
        </label>
      )}
    </ActionDialog>
  )
}
