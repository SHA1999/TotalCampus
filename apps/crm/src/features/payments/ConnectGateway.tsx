import { useState } from 'react'
import type { GatewayConnect } from '@campus/contracts'
import { Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import type { gateways } from './gateways'

const secret = {
  type: 'password',
  required: true,
  minLength: 8,
  maxLength: 300,
  autoComplete: 'off',
  spellCheck: false,
} as const

export function ConnectGateway({
  gateway: { name, keys },
  replacing,
  close,
  done,
}: {
  gateway: (typeof gateways)[number]
  replacing: boolean
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const [mode, setMode] = useState<'Live' | 'Test'>('Live')
  return (
    <ActionDialog
      title={(replacing ? 'Replace your ' : 'Add your ') + name + ' keys'}
      action="Check and save keys"
      close={close}
      submit={async (form) => {
        const field = (key: string) => String(form.get(key)).trim()
        const body: GatewayConnect =
          name === 'Razorpay'
            ? {
                provider: name,
                keyId: field('keyId'),
                keySecret: field('keySecret'),
                webhookSecret: field('webhookSecret'),
              }
            : { provider: name, mode, appId: field('appId'), secret: field('secret') }
        await request('payments/connect', token, body)
        done()
      }}
    >
      <p className="full finance-copy">
        Find them in your{' '}
        <a className="text-action" href={keys} target="_blank" rel="noopener noreferrer">
          {name} dashboard
        </a>
        . Fees go straight to the bank account of that {name} account.
      </p>
      {name === 'Razorpay' ? (
        <>
          <label className="full">
            Key ID
            <input
              name="keyId"
              required
              maxLength={60}
              placeholder="rzp_live_…"
              pattern="rzp_(test|live)_[A-Za-z0-9]{6,40}"
              data-pattern-message="A Razorpay key ID starts with rzp_live_ or rzp_test_."
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <label className="full">
            Key secret
            <input name="keySecret" {...secret} />
          </label>
          <label className="full">
            Webhook secret
            <input name="webhookSecret" {...secret} />
            <small>
              Make up a long password. You enter the same one in Razorpay in the next step.
            </small>
          </label>
        </>
      ) : (
        <>
          <label className="full">
            Kind of keys
            <Select
              label="Kind of keys"
              value={mode}
              options={[
                { value: 'Live', label: 'Live, for real payments' },
                { value: 'Test', label: 'Test, no money moves' },
              ]}
              onChange={(value) => setMode(value as typeof mode)}
            />
          </label>
          <label className="full">
            App ID
            <input name="appId" required maxLength={100} autoComplete="off" spellCheck={false} />
          </label>
          <label className="full">
            Secret key
            <input name="secret" {...secret} />
          </label>
        </>
      )}
      <p className="full finance-copy">
        The keys are encrypted on the server. Nobody can read them here again.
      </p>
    </ActionDialog>
  )
}
