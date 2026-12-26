import { useState } from 'react'
import { ArrowLeft, Pencil } from 'lucide-react'
import type { PlatformInvoice, SchoolDetail } from '@campus/contracts'
import { Button } from '@campus/ui'
import { useNotice } from '@campus/workspace/features/forms/shared'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useQuery } from '@campus/workspace/lib/useQuery'
import { exactMoney, pretty, when } from '@campus/workspace/lib/format'
import { InvoiceTable } from '../invoices/InvoiceTable'
import { IssueInvoice } from '../invoices/IssueInvoice'
import { Joined, SignIns } from '../shared/Columns'
import { count, Loading, Log, size, StateBadge } from '../shared/Shared'
import { EditAccount } from './EditAccount'
import { Limit } from './Limit'
import { ChangeState } from './ChangeState'

export function SchoolView({ school }: { school: string }) {
  const { data: workspace, open, version } = useWorkspace()
  const role = workspace.permissions.platform
  const { data, error, reload } = useQuery<SchoolDetail>('platform/schools/' + school, version)
  const [dialog, setDialog] = useState<'edit' | 'invoice' | 'Active' | 'Paused' | 'Closed'>()
  const { setNotice, toast } = useNotice()
  if (!data) return <Loading {...{ error, reload }} label="School" />
  const x = data.account
  const manages = role !== 'Viewer'
  const saved = (message: string) => {
    setDialog(undefined)
    setNotice(message)
    void reload()
  }
  return (
    <div className="owner">
      <div>
        <button className="text-action owner-back" onClick={() => open('Schools')}>
          <ArrowLeft size={15} />
          All schools
        </button>
        <header className="heading">
          <div>
            <div className="owner-title">
              <h1>{x.name}</h1>
              <StateBadge state={x.status} />
            </div>
            <p>
              {[x.city, `ID ${x.school}`, x.codes.length && `code ${x.codes.join(', ')}`]
                .filter(Boolean)
                .join(', ')}
            </p>
          </div>
          {manages && (
            <div className="finance-actions">
              <Button variant="secondary" onClick={() => setDialog('edit')}>
                <Pencil size={15} />
                Edit account
              </Button>
              {x.status !== 'Closed' && (
                <Button onClick={() => setDialog('invoice')}>Issue invoice</Button>
              )}
            </div>
          )}
        </header>
      </div>
      {error && <div role="alert">{error}</div>}
      {(x.status === 'Paused' || x.status === 'Closed') && (
        <p className="banner owner-paused" role="note">
          <span>
            Nobody at this school can sign in, and its public forms are closed. Reason: {x.reason}
          </span>
        </p>
      )}
      <dl className="owner-figures">
        <div>
          <dt>Students</dt>
          <dd>
            <Limit account={x} />
          </dd>
        </div>
        <div>
          <dt>Staff accounts</dt>
          <dd>{count(x.staff)}</dd>
        </div>
        <div>
          <dt>Family accounts</dt>
          <dd>{count(x.families)}</dd>
        </div>
        <div>
          <dt>Active in 30 days</dt>
          <dd>{count(x.activeMonth)}</dd>
        </div>
        <div>
          <dt>Branches</dt>
          <dd>{count(x.branches)}</dd>
        </div>
        <div>
          <dt>Leads</dt>
          <dd>{count(x.leads)}</dd>
        </div>
        <div>
          <dt>Files</dt>
          <dd>{size(x.bytes)}</dd>
        </div>
      </dl>
      <div className="owner-split">
        <section aria-labelledby="subscription-title">
          <h2 id="subscription-title">
            {x.plan ? `${exactMoney(x.monthly)} a month on ${x.plan.name}` : 'No plan yet'}
          </h2>
          <p>
            {x.plan
              ? `At ${count(x.students)} students, before GST${x.discount ? `, after a ${x.discount}% discount` : ''}.`
              : 'Choose a plan under Edit account to issue invoices.'}
          </p>
          <dl className="owner-facts">
            {x.status === 'Trial' && (
              <>
                <dt>Trial ends</dt>
                <dd>{x.trialEnds ? pretty(x.trialEnds, true) : 'No date'}</dd>
              </>
            )}
            <dt>Looked after by</dt>
            <dd>{x.managerName ?? 'Nobody yet'}</dd>
            <dt>Contact</dt>
            <dd>
              {x.contact || 'Not known'}
              {x.phone && <a href={'tel:' + x.phone}>{x.phone}</a>}
              {x.email && <a href={'mailto:' + x.email}>{x.email}</a>}
            </dd>
            <dt>Joined</dt>
            <dd>{x.joined ? pretty(x.joined, true) : 'Before this portal'}</dd>
            <dt>Last used</dt>
            <dd>{x.seen ? when(x.seen) : 'Never'}</dd>
            {x.note && (
              <>
                <dt>Note</dt>
                <dd className="owner-note">{x.note}</dd>
              </>
            )}
          </dl>
          {manages && (
            <div className="finance-actions">
              {x.status !== 'Active' && (x.status !== 'Closed' || role === 'Owner') && (
                <Button variant="secondary" onClick={() => setDialog('Active')}>
                  {x.status === 'Trial' ? 'End trial and make active' : 'Open the school again'}
                </Button>
              )}
              {(x.status === 'Active' || x.status === 'Trial') && (
                <Button variant="secondary" onClick={() => setDialog('Paused')}>
                  Pause school
                </Button>
              )}
              {x.status !== 'Closed' && role === 'Owner' && (
                <button className="text-action owner-danger" onClick={() => setDialog('Closed')}>
                  Close account
                </button>
              )}
            </div>
          )}
        </section>
        <section aria-labelledby="connected-title">
          <h2 id="connected-title">What the school has set up</h2>
          <p>Schools enter their own keys. You see only which provider they use.</p>
          <dl className="owner-facts">
            {data.connected.map((c) => (
              <div key={c.name}>
                <dt>{c.name}</dt>
                <dd>{c.provider === 'Sandbox' ? 'Practice only' : (c.provider ?? 'Not set up')}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
      <div className="owner-split">
        <section aria-labelledby="joined-title">
          <h2 id="joined-title">New students</h2>
          <p>Students added in each of the last 12 months.</p>
          <Joined points={data.growth.joined} />
        </section>
        <section aria-labelledby="signins-title">
          <h2 id="signins-title">People signing in each day</h2>
          <p>Staff, parents and students over the last 30 days.</p>
          <SignIns points={data.growth.signIns} />
        </section>
      </div>
      <section aria-labelledby="invoices-title">
        <h2 id="invoices-title">Invoices</h2>
        <InvoiceTable
          invoices={data.invoices}
          manages={manages}
          changed={(message) => saved(message)}
          empty="No invoices yet."
        />
      </section>
      <section aria-labelledby="activity-title">
        <h2 id="activity-title">Activity</h2>
        <Log entries={data.activity} />
      </section>
      {dialog === 'edit' && (
        <EditAccount
          account={x}
          close={() => setDialog(undefined)}
          done={() => saved('Account saved')}
        />
      )}
      {dialog === 'invoice' && (
        <IssueInvoice
          schools={[x]}
          close={() => setDialog(undefined)}
          done={(invoice: PlatformInvoice) => saved(`Invoice ${invoice.number} issued`)}
        />
      )}
      {(dialog === 'Active' || dialog === 'Paused' || dialog === 'Closed') && (
        <ChangeState
          account={x}
          status={dialog}
          close={() => setDialog(undefined)}
          done={() =>
            saved(
              { Active: 'The school is open', Paused: 'School paused', Closed: 'Account closed' }[
                dialog
              ],
            )
          }
        />
      )}
      {toast}
    </div>
  )
}
