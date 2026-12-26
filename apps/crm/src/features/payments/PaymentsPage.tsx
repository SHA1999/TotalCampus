'use client'
import { useState } from 'react'
import { Check, Copy, CreditCard, Pencil, Trash2 } from 'lucide-react'
import type { GatewayName, PaymentGateway, PaymentSettings } from '@campus/contracts'
import { Button, Tooltip, useConfirmation, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useWork } from '@campus/workspace/lib/useWork'
import { exactMoney, when } from '@campus/workspace/lib/format'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { ConnectGateway } from './ConnectGateway'
import { GatewayIcon, gateways } from './gateways'
import './payments.css'

export function PaymentsPage() {
  const { token, data: workspace } = useWorkspace()
  const { data, error, reload } = useReport<PaymentSettings>('payments/settings')
  const [adding, setAdding] = useState<GatewayName>()
  const [problem, setProblem] = useState('')
  const { setNotice, toast } = useNotice()
  const { working, run } = useWork()
  const { ask, confirmation } = useConfirmation()
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="Payment settings" />
    )
  const { provider, ready } = data
  const accountOf = (name: PaymentGateway) => data.accounts.find((a) => a.provider === name)
  const used = provider && provider !== 'Sandbox' ? accountOf(provider) : undefined
  const lost = !!provider && provider !== 'Sandbox' && !used
  const state =
    provider === 'Sandbox'
      ? {
          title: 'Practice payments are on',
          text: 'Families can press Pay and their bills are marked as paid, but no money moves. Turn this off before real families sign in.',
        }
      : lost
        ? {
            title: ready ? `Add the ${provider} keys again` : 'Online payment is paused',
            text: 'Families are asked to pay at the office until then.',
          }
        : used
          ? {
              title: `Families pay online with ${provider}`,
              text: used.live
                ? `Money goes to your school’s own ${provider} account.`
                : 'These are test keys, so no money moves. Bills are still marked as paid.',
            }
          : {
              title: 'Online payment is off',
              text: 'Families are asked to pay at the school office. Add a provider below to take payments online.',
            }
  const attempt = (key: string, step: () => Promise<void>) =>
    run(key, async () => {
      setProblem('')
      try {
        await step()
      } catch (err) {
        setProblem((err as Error).message)
      }
    })
  const choose = (next: PaymentGateway | null, message: string) =>
    attempt(next ?? 'off', async () => {
      await request('payments/settings', token, { provider: next, version: data.version })
      setNotice(message)
      await reload()
    })
  async function practise() {
    const sure = await ask({
      title: 'Turn on practice payments?',
      description:
        'Anyone who signs in as a parent can mark a real bill as paid without paying. Use this only to try things out.',
      action: 'Turn on practice payments',
      destructive: true,
    })
    if (sure) await choose('Sandbox', 'Practice payments are on')
  }
  async function remove(name: GatewayName) {
    const sure = await ask({
      title: `Remove the ${name} keys?`,
      description:
        (provider === name ? 'Families can no longer pay online. ' : '') +
        `Payments already made through ${name} can then be refunded only on its own website.`,
      action: 'Remove keys',
      destructive: true,
    })
    if (!sure) return
    await attempt('remove', async () => {
      await request('payments/disconnect', token, { provider: name })
      setNotice('Keys removed')
      await reload()
    })
  }
  return (
    <div className="finance-page pay-page">
      <header className="heading">
        <div>
          <h1>Payments</h1>
          <p>Let families pay school fees and admission fees online. This is optional.</p>
        </div>
      </header>
      {(error || problem) && <div role="alert">{error || problem}</div>}
      <section
        className="panel pay-state"
        aria-label="Online payment"
        data-on={!!used || undefined}
        data-practice={provider === 'Sandbox' || undefined}
      >
        <CreditCard size={22} aria-hidden />
        <div>
          <h2>{state.title}</h2>
          <p>{state.text}</p>
        </div>
        {provider ? (
          <Button
            variant="secondary"
            disabled={!!working}
            onClick={() => void choose(null, 'Online payment is off')}
          >
            {working === 'off' ? <Working>Saving…</Working> : 'Turn off'}
          </Button>
        ) : (
          <Button variant="secondary" disabled={!!working} onClick={() => void practise()}>
            {working === 'Sandbox' ? <Working>Saving…</Working> : 'Practise without money'}
          </Button>
        )}
      </section>
      {!ready && (
        <p className="banner" role="note">
          <span>
            {data.demo
              ? 'Keys cannot be added in the demo. In a real school, an administrator adds them here.'
              : 'Payments cannot be set up right now. Contact the team that looks after your system.'}
          </span>
        </p>
      )}
      <section aria-labelledby="gateways-title">
        <h2 id="gateways-title">Providers</h2>
        <div className="pay-providers">
          {gateways.map((x) => {
            const account = accountOf(x.name)
            const on = provider === x.name && !!account
            const recent = data.recent.find((r) => r.gateway === x.name)
            const heard = data.heard.find((r) => r.gateway === x.name)
            return (
              <section
                key={x.name}
                className="panel pay-provider"
                aria-label={x.name}
                data-used={on || undefined}
              >
                <div className="pay-head">
                  <GatewayIcon name={x.name} />
                  <h3>{x.name}</h3>
                  {account && (
                    <span className={'badge ' + (on ? 's4' : 's0')}>
                      {on ? 'In use' : 'Keys added'}
                    </span>
                  )}
                </div>
                <p>{x.about}</p>
                {account && (
                  <>
                    <dl>
                      <dt>Keys</dt>
                      <dd className="pay-keys">
                        <span>
                          {account.hint}, {account.live ? 'live' : 'test'}
                        </span>
                        <Tooltip label="Replace keys">
                          <button
                            className="icon"
                            aria-label={`Replace ${x.name} keys`}
                            disabled={!ready}
                            onClick={() => setAdding(x.name)}
                          >
                            <Pencil size={15} />
                          </button>
                        </Tooltip>
                        <Tooltip label="Remove keys">
                          <button
                            className="icon"
                            aria-label={`Remove ${x.name} keys`}
                            onClick={() => void remove(x.name)}
                          >
                            <Trash2 size={15} />
                          </button>
                        </Tooltip>
                      </dd>
                      <dt>Last 30 days</dt>
                      <dd>
                        {recent
                          ? `${exactMoney(recent.amount)} in ${recent.paid} ${recent.paid === 1 ? 'payment' : 'payments'}`
                          : 'No payments yet'}
                      </dd>
                    </dl>
                    <Webhook
                      school={workspace.school}
                      gateway={x}
                      heard={heard && when(heard.at)}
                    />
                  </>
                )}
                {account ? (
                  !on && (
                    <Button
                      disabled={!ready || !!working}
                      onClick={() => void choose(x.name, `Families now pay with ${x.name}`)}
                    >
                      {working === x.name ? <Working>Saving…</Working> : `Use ${x.name}`}
                    </Button>
                  )
                ) : (
                  <Button variant="secondary" disabled={!ready} onClick={() => setAdding(x.name)}>
                    Add keys
                  </Button>
                )}
              </section>
            )
          })}
        </div>
      </section>
      {adding && (
        <ConnectGateway
          gateway={gateways.find((x) => x.name === adding)!}
          replacing={!!accountOf(adding)}
          close={() => setAdding(undefined)}
          done={() => {
            setNotice(adding + ' keys saved')
            setAdding(undefined)
            void reload()
          }}
        />
      )}
      {confirmation}
      {toast}
    </div>
  )
}

// The provider reports payments to this address, also when a family closes the page too early.
function Webhook({
  school,
  gateway,
  heard,
}: {
  school: string
  gateway: (typeof gateways)[number]
  heard?: string
}) {
  const [copied, setCopied] = useState(false)
  const address = `${window.location.origin}/api/hooks/${school}/${gateway.name}`
  return (
    <div className="pay-webhook">
      <strong>{heard ? `${gateway.name} last reported at ${heard}` : 'One more step'}</strong>
      <p>
        {heard ? 'Its webhook uses this address.' : 'Add this address under '}
        {!heard && (
          <a
            className="text-action"
            href={gateway.webhooks}
            target="_blank"
            rel="noopener noreferrer"
          >
            Webhooks in {gateway.name}
          </a>
        )}
        {!heard && `, for these events: ${gateway.events.join(', ')}.`}
        {!heard && gateway.name === 'Razorpay' && ' Use the webhook secret you chose.'}
      </p>
      <div>
        <input readOnly aria-label={`${gateway.name} webhook address`} value={address} />
        <Button
          variant="secondary"
          aria-label={`Copy ${gateway.name} webhook address`}
          onClick={() =>
            void navigator.clipboard.writeText(address).then(() => {
              setCopied(true)
              setTimeout(() => setCopied(false), 2500)
            })
          }
        >
          {copied ? <Check size={15} /> : <Copy size={15} />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
    </div>
  )
}
