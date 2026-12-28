'use client'
import { useState } from 'react'
import {
  paymentMethods,
  type AssetCommand,
  type AssetDetails,
  type DisposalCommand,
  type SchoolAsset,
} from '@campus/contracts'
import { DatePicker, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { CostBranchField, costBranchOf } from '@campus/workspace/features/branches/Branches'
import {
  ActionDialog,
  rupeeInput,
  toPaise,
  toRupees,
} from '@campus/workspace/features/forms/shared'
import { exactMoney } from '@campus/workspace/lib/format'

const months = (years: FormDataEntryValue | null) => (years ? Number(years) * 12 : null)

function Terms({ asset }: { asset?: SchoolAsset }) {
  return (
    <>
      <label>
        Useful life (years)
        <input
          name="life"
          type="number"
          min={1}
          max={50}
          readOnly={asset?.posted}
          defaultValue={asset?.life ? asset.life / 12 : ''}
        />
        <small>Leave empty for no depreciation.</small>
      </label>
      <label>
        Value at the end (₹)
        <input
          {...rupeeInput}
          name="salvage"
          readOnly={asset?.posted}
          defaultValue={toRupees(asset?.salvage ?? 0)}
        />
        <small>What it may sell for when its life is over.</small>
      </label>
    </>
  )
}

export function OwnedDialog({
  today,
  close,
  done,
}: {
  today: string
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  return (
    <ActionDialog
      title="Add owned asset"
      action="Add asset"
      close={close}
      submit={async (form, id) => {
        const text = (name: string) => String(form.get(name) ?? '')
        const body = {
          id,
          name: text('name'),
          location: text('location'),
          acquired: text('acquired'),
          posted: text('posted'),
          cost: toPaise(text('cost')),
          opening: toPaise(text('opening')),
          salvage: toPaise(text('salvage')),
          life: months(form.get('life')),
          branchId: costBranchOf(form.get('branch')),
        } satisfies AssetCommand
        await request('erp/assets', token, body)
        done()
      }}
    >
      <p className="full finance-copy">
        Use this for something the school owned before CampusWeave. For a new purchase, enter the
        supplier’s bill in Purchasing.
      </p>
      <label>
        Name
        <input name="name" required minLength={2} maxLength={80} placeholder="School bus" />
      </label>
      <label>
        Location (optional)
        <input name="location" maxLength={80} placeholder="Yard" />
      </label>
      <DatePicker label="Bought on" name="acquired" required today={today} />
      <DatePicker label="Entry date" name="posted" required today={today} defaultValue={today} />
      <label>
        Cost (₹)
        <input {...rupeeInput} name="cost" required />
      </label>
      <label>
        Depreciation so far (₹)
        <input {...rupeeInput} name="opening" defaultValue="0" />
        <small>Any earlier months you leave out are charged to this year.</small>
      </label>
      <Terms />
      <CostBranchField className="full" />
    </ActionDialog>
  )
}

export function DetailsDialog({
  asset,
  close,
  done,
}: {
  asset: SchoolAsset
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  return (
    <ActionDialog
      title={`Edit ${asset.code}`}
      action="Save asset"
      close={close}
      submit={async (form) => {
        const body = {
          name: String(form.get('name')),
          location: String(form.get('location')),
          salvage: toPaise(form.get('salvage')),
          life: months(form.get('life')),
          version: asset.version,
          branchId: costBranchOf(form.get('branch')),
        } satisfies AssetDetails
        await request('erp/assets/' + asset.id, token, body)
        done()
      }}
    >
      <label>
        Name
        <input name="name" required minLength={2} maxLength={80} defaultValue={asset.name} />
      </label>
      <label>
        Location (optional)
        <input name="location" maxLength={80} defaultValue={asset.location} />
      </label>
      <Terms asset={asset} />
      <CostBranchField className="full" current={asset.branch}>
        Another branch pays the depreciation from the next posting.
      </CostBranchField>
      {asset.posted && (
        <p className="full finance-copy">
          Depreciation is already posted, so the life and end value are fixed.
        </p>
      )}
    </ActionDialog>
  )
}

export function DisposeDialog({
  asset,
  today,
  close,
  done,
}: {
  asset: SchoolAsset
  today: string
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const [how, setHow] = useState('Sold')
  return (
    <ActionDialog
      title={'Dispose of ' + asset.name}
      action={how === 'Sold' ? 'Record sale' : 'Scrap asset'}
      destructive
      close={close}
      submit={async (form, id) => {
        const common = { id, posted: String(form.get('posted')), version: asset.version }
        const body: DisposalCommand =
          how === 'Sold'
            ? {
                ...common,
                how: 'Sold',
                proceeds: toPaise(form.get('proceeds')),
                method: paymentMethods.find((m) => m === form.get('method')) ?? 'Bank transfer',
              }
            : { ...common, how: 'Scrapped' }
        await request(`erp/assets/${asset.id}/dispose`, token, body)
        done()
      }}
    >
      <p className="full finance-copy">
        {asset.code} is worth {exactMoney(asset.cost - asset.depreciated)} in the accounts. The
        difference from any sale price is recorded as a gain or loss.
      </p>
      <label>
        What happened
        <Select
          label="What happened"
          value={how}
          options={['Sold', 'Scrapped']}
          onChange={setHow}
        />
      </label>
      <DatePicker label="Date" name="posted" required today={today} defaultValue={today} />
      {how === 'Sold' && (
        <>
          <label>
            Sold for (₹)
            <input {...rupeeInput} name="proceeds" required />
          </label>
          <label>
            Received by
            <Select
              name="method"
              label="Received by"
              options={paymentMethods}
              defaultValue="Bank transfer"
            />
          </label>
        </>
      )}
    </ActionDialog>
  )
}
