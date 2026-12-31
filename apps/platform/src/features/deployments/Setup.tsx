import { useState } from 'react'
import type {
  FirstAccount as Account,
  FleetRollout,
  FleetServer,
  PlatformRole,
} from '@campus/contracts'
import { Button, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useWork } from '@campus/workspace/lib/useWork'
import { Handover } from '../shared/Handover'
import { StepList } from './History'
import { TryAgain } from './SetUpServer'

// A server that is being set up, from the first connection to the first administrator's password.
export function Setup({
  server: s,
  rollout,
  role,
  changed,
}: {
  server: FleetServer
  rollout?: FleetRollout
  role: PlatformRole | null
  changed: (message?: string) => void
}) {
  const { token } = useWorkspace()
  const { working, run } = useWork()
  const [again, setAgain] = useState(false)
  const [account, setAccount] = useState<Account>()
  const [error, setError] = useState('')
  const setup = s.setup!
  const job = rollout?.jobs.find((j) => j.server === s.id)
  const failed = setup.status === 'Failed' ? setup.error : job?.status === 'Failed' ? job.error : ''
  const ready = !!s.release && job?.status !== 'Failed'
  const act = (name: string, work: () => Promise<void>) =>
    void run(name, async () => {
      setError('')
      try {
        await work()
      } catch (err) {
        setError((err as Error).message)
      }
    })
  return (
    <section
      className="panel fleet-rollout"
      aria-labelledby={'setup-' + s.id}
      data-state={failed ? 'Paused' : undefined}
    >
      <header>
        <div>
          <h2 id={'setup-' + s.id}>
            {ready
              ? `${s.name} is ready`
              : failed
                ? `${s.name} is not set up yet`
                : `Setting up ${s.name}`}
          </h2>
          <p role="status">{failed || said(s, ready)}</p>
        </div>
        {role === 'Owner' && (
          <div className="finance-actions">
            {setup.account && (
              <Button
                disabled={!!working}
                onClick={() =>
                  act('account', async () =>
                    setAccount(
                      await request<Account>(`platform/fleet/setups/${s.id}/account`, token, {}),
                    ),
                  )
                }
              >
                Show first password
              </Button>
            )}
            {s.state === 'Waiting' && setup.status !== 'Connecting' && (
              <Button variant={failed ? 'default' : 'secondary'} onClick={() => setAgain(true)}>
                {setup.status === 'Manual' ? 'Make a new command' : 'Try again'}
              </Button>
            )}
            {rollout?.status === 'Paused' && job?.status === 'Failed' && (
              <Button
                disabled={!!working}
                onClick={() =>
                  act('retry', async () => {
                    await request('platform/fleet/updates/' + rollout.id, token, {
                      version: rollout.version,
                      action: 'retry',
                      reason: '',
                    })
                    changed('Trying again')
                  })
                }
              >
                {working === 'retry' ? <Working>Trying again…</Working> : 'Try again'}
              </Button>
            )}
          </div>
        )}
      </header>
      {error && <div role="alert">{error}</div>}
      {!ready && <StepList steps={[...setup.steps, ...(job?.steps ?? [])]} />}
      {again && (
        <TryAgain
          server={s}
          close={() => setAgain(false)}
          done={(message) => {
            if (message) setAgain(false)
            changed(message)
          }}
        />
      )}
      {account && (
        <Handover
          title={`${s.schools[0]?.name ?? s.name} is ready`}
          address={s.address}
          {...account}
          action="Done"
          close={() => {
            setAccount(undefined)
            changed()
          }}
        >
          You can look again for ten minutes. After that the password is gone.
        </Handover>
      )}
    </section>
  )
}
function said(s: FleetServer, ready: boolean) {
  const { status, account } = s.setup!
  if (ready)
    return account
      ? 'Give the first administrator their password. It is kept here until somebody has looked at it.'
      : 'The school can start.'
  if (s.state !== 'Waiting')
    return 'The server has joined and installs the release. This takes a few minutes.'
  if (status === 'Manual')
    return 'Run the command on the server. It works once, for an hour, and the server appears here by itself.'
  if (status === 'Connected') return 'Installed. Waiting for the first report of the server.'
  return 'This takes about five minutes. You can close this page.'
}
