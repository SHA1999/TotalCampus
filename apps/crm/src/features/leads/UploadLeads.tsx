import { useState } from 'react'
import {
  leadImportLimit,
  leadOwners,
  sources,
  type LeadImportCheck,
  type LeadImportCommand,
  type LeadFixDownload,
  type LeadImportResult,
} from '@campus/contracts'
import { Button, Checkbox, Dialog, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { saveCsv } from '@campus/workspace/lib/csv'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { guessUses, readFile, readText, toRows, type List, type Use } from './readList'
import { PastUploads } from './PastUploads'
import './leads.css'

const uses: { value: Use; label: string }[] = [
  { value: 'guardian', label: 'Parent name' },
  { value: 'student', label: 'Student name' },
  { value: 'phone', label: 'Mobile number' },
  { value: 'email', label: 'Email' },
  { value: 'grade', label: 'Class' },
  { value: 'note', label: 'Add to note' },
  { value: 'skip', label: 'Leave out' },
]
const count = (n: number, one: string, many = one + 's') =>
  n.toLocaleString('en-IN') + ' ' + (n === 1 ? one : many)

export function UploadLeads({
  close,
  done,
  changed,
}: {
  close: () => void
  done: (message: string) => void
  changed: () => void
}) {
  const { data, token } = useWorkspace()
  const [step, setStep] = useState<'add' | 'match' | 'check' | 'past'>('add')
  const [pasted, setPasted] = useState('')
  const [list, setList] = useState<List>()
  const [columns, setColumns] = useState<Use[]>([])
  const [check, setCheck] = useState<LeadImportCheck>()
  // One ID for this list, so pressing the button again after a lost connection saves nothing twice.
  const [requestId, setRequestId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [origin, setOrigin] = useState('')
  const [source, setSource] = useState<LeadImportCommand['source']>('Uploaded list')
  const [campaign, setCampaign] = useState('')
  const [owner, setOwner] = useState('rules')
  const [replyDays, setReplyDays] = useState('7')
  const [automate, setAutomate] = useState(false)
  const [includeClosed, setIncludeClosed] = useState(false)

  // Runs one step at a time and shows what went wrong.
  async function attempt(work: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  function take(next: List) {
    if (!next.rows.length) throw Error('This list has no rows.')
    if (next.rows.length > leadImportLimit)
      throw Error(
        `This list has ${count(next.rows.length, 'row')}. Split it into files of up to ${leadImportLimit.toLocaleString('en-IN')} rows.`,
      )
    setList(next)
    setColumns(guessUses(next))
    setStep('match')
  }
  function toCheck() {
    if (!list) return
    void attempt(async () => {
      if (!columns.includes('guardian') && !columns.includes('student'))
        throw Error('Choose which column holds the name.')
      if (!columns.includes('phone') && !columns.includes('email'))
        throw Error('Choose which column holds the mobile number or email.')
      setCheck(await request('leads/imports/check', token, { rows: toRows(list, columns) }))
      setRequestId(crypto.randomUUID())
      setStep('check')
    })
  }
  function save() {
    if (!list || !check) return
    void attempt(async () => {
      if (origin.trim().length < 2) throw Error('Enter where this list came from.')
      const result = await request<LeadImportResult>('leads/imports', token, {
        requestId,
        fileName: list.name.slice(0, 160),
        origin: origin.trim(),
        source,
        campaign: campaign.trim(),
        owner: owner === 'rules' ? '' : owner,
        replyDays: Number(replyDays),
        automate,
        includeClosed,
        rows: toRows(list, columns),
      } satisfies LeadImportCommand)
      done(count(result.saved, 'lead') + ' added to New')
    })
  }
  const choose = (at: number, use: Use) =>
    // Each lead field comes from one column. The note can collect several.
    setColumns((old) =>
      old.map((u, i) => (i === at ? use : u === use && use !== 'note' ? 'skip' : u)),
    )

  const of = (status: string) => check?.rows.filter((r) => r.status === status) ?? []
  const fix = of('Fix'),
    closed = of('Closed'),
    repeats = of('Repeat')
  const adding = (check?.ready ?? 0) + (includeClosed ? closed.length : 0)
  // Row numbers as they appear in the file.
  const line = (index: number) => index + (list?.headers.some(Boolean) ? 2 : 1)

  return (
    <Dialog
      size="wide"
      title={step === 'past' ? 'Past uploads' : 'Upload leads'}
      close={() => !busy && close()}
    >
      <div className="import-body upload-leads">
        {step === 'add' && (
          <>
            <p className="finance-copy">
              A name and a mobile number are enough. Any column order works, up to{' '}
              {leadImportLimit.toLocaleString('en-IN')} rows at a time. Nothing is saved until you
              have checked the rows.
            </p>
            <label className="import-file">
              Excel or CSV file
              <input
                type="file"
                accept=".xlsx,.csv,.tsv,.txt"
                disabled={busy}
                onChange={(e) => {
                  const file = e.currentTarget.files?.[0]
                  if (file) void attempt(async () => take(await readFile(file)))
                }}
              />
            </label>
            <div className="grid">
              <label className="full">
                Or paste rows
                <textarea
                  rows={5}
                  value={pasted}
                  placeholder={'Ramesh Kumar, 98765 43210\nSunita Rao, 98765 43211'}
                  onChange={(e) => setPasted(e.target.value)}
                />
              </label>
            </div>
            <div className="upload-links">
              <button
                className="text-action upload-link"
                onClick={() =>
                  saveCsv('leads-template.csv', [
                    ['Parent name', 'Mobile', 'Student name', 'Class', 'Email', 'Note'],
                  ])
                }
              >
                Blank template
              </button>
              <button className="text-action" onClick={() => setStep('past')}>
                Past uploads
              </button>
            </div>
          </>
        )}
        {step === 'match' && list && (
          <>
            <p className="finance-copy">
              {count(list.rows.length, 'row')} in {list.name}. Check what each column holds.
            </p>
            <div className="table-wrap finance-table">
              <table>
                <thead>
                  <tr>
                    <th>Column</th>
                    <th>First values</th>
                    <th>Use as</th>
                  </tr>
                </thead>
                <tbody>
                  {list.headers.map((header, i) => {
                    const name = header || 'Column ' + (i + 1)
                    return (
                      <tr key={i}>
                        <td data-label="Column">{name}</td>
                        <td className="wrap" data-label="First values">
                          {list.rows
                            .map((r) => r[i])
                            .filter(Boolean)
                            .slice(0, 2)
                            .join(', ') || 'Empty'}
                        </td>
                        <td data-label="Use as">
                          <Select
                            label={'Use ' + name + ' as'}
                            value={columns[i]}
                            options={uses}
                            onChange={(v) => choose(i, v as Use)}
                          />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
        {step === 'check' && check && list && (
          <>
            <ul className="upload-counts" aria-label="Row check">
              <li>
                <b>{check.ready.toLocaleString('en-IN')}</b> ready
              </li>
              <li>
                <b>{repeats.length.toLocaleString('en-IN')}</b> already a lead or repeated
              </li>
              <li>
                <b>{fix.length.toLocaleString('en-IN')}</b> to fix
              </li>
            </ul>
            {check.rows.length > 0 && (
              <>
                <div className="table-wrap finance-table import-errors upload-left-out">
                  <table>
                    <thead>
                      <tr>
                        <th>Row</th>
                        <th>Left out because</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...fix, ...closed, ...repeats].slice(0, 100).map((r) => (
                        <tr key={r.index}>
                          <td data-label="Row">{line(r.index)}</td>
                          <td className="wrap" data-label="Left out because">
                            {r.lead ? (
                              <a
                                href={'/admissions?lead=' + r.lead}
                                target="_blank"
                                rel="noreferrer"
                              >
                                {r.reason}
                              </a>
                            ) : r.twin === undefined ? (
                              r.reason
                            ) : (
                              'Same contact as row ' + line(r.twin)
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {check.rows.length > 100 && <small>The first 100 are shown.</small>}
              </>
            )}
            {fix.length > 0 && data.permissions.crmAdmin && (
              <button
                className="text-action upload-link"
                disabled={busy}
                onClick={() =>
                  void attempt(async () => {
                    await request('leads/imports/fix/download', token, {
                      rows: fix.length,
                      fileName: list.name.slice(0, 160),
                    } satisfies LeadFixDownload)
                    saveCsv('leads-to-fix.csv', [
                      [...list.headers.map((h, i) => h || 'Column ' + (i + 1)), 'What to fix'],
                      ...fix.map((r) => [
                        ...list.headers.map((_, i) => list.rows[r.index][i] ?? ''),
                        r.reason,
                      ]),
                    ])
                  })
                }
              >
                Download {count(fix.length, 'row')} to fix
              </button>
            )}
            {closed.length > 0 && (
              <label className="check">
                <Checkbox
                  checked={includeClosed}
                  onCheckedChange={(on) => setIncludeClosed(on === true)}
                />
                Also add {count(closed.length, 'person', 'people')} whose earlier lead was lost or
                admitted
              </label>
            )}
            {adding > 0 && (
              <fieldset disabled={busy} className="grid finance-grid">
                <label className="full">
                  Where did this list come from?
                  <input
                    value={origin}
                    maxLength={120}
                    placeholder="For example, Education fair in Pune, December"
                    onChange={(e) => setOrigin(e.target.value)}
                  />
                </label>
                <label>
                  Source
                  <Select
                    label="Source"
                    value={source}
                    options={sources}
                    onChange={(v) => setSource(v as typeof source)}
                  />
                </label>
                <label>
                  Campaign (optional)
                  <input
                    value={campaign}
                    maxLength={80}
                    list="upload-campaigns"
                    onChange={(e) => setCampaign(e.target.value)}
                  />
                  <datalist id="upload-campaigns">
                    {data.crm.campaigns.map((c) => (
                      <option key={c.id} value={c.name} />
                    ))}
                  </datalist>
                </label>
                <label>
                  Owner
                  <Select
                    label="Owner"
                    value={owner}
                    options={[
                      { value: 'rules', label: 'Use assignment rules' },
                      ...leadOwners(data.crm.team)
                        .filter((t) => t.active)
                        .map((t) => ({ value: t.login, label: t.name })),
                    ]}
                    onChange={setOwner}
                  />
                </label>
                <label>
                  First reply due
                  <Select
                    label="First reply due"
                    value={replyDays}
                    options={['1', '3', '7', '14', '30'].map((d) => ({
                      value: d,
                      label: 'In ' + d + (d === '1' ? ' day' : ' days'),
                    }))}
                    onChange={setReplyDays}
                  />
                </label>
                <label className="check full">
                  <Checkbox checked={automate} onCheckedChange={(on) => setAutomate(on === true)} />
                  Start automatic tasks and nurture messages for these leads
                </label>
              </fieldset>
            )}
          </>
        )}
        {step === 'past' && <PastUploads changed={changed} />}
        {error && <div role="alert">{error}</div>}
      </div>
      <footer>
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() => {
            setError('')
            if (step === 'add') close()
            else setStep(step === 'check' ? 'match' : 'add')
          }}
        >
          {step === 'add' ? 'Cancel' : 'Back'}
        </Button>
        {step === 'add' && (
          <Button
            type="button"
            disabled={busy || !pasted.trim()}
            onClick={() => void attempt(async () => take(readText('Pasted list', pasted)))}
          >
            Next
          </Button>
        )}
        {step === 'match' && (
          <Button type="button" disabled={busy} onClick={toCheck}>
            {busy ? 'Checking…' : 'Check rows'}
          </Button>
        )}
        {step === 'check' && (
          <Button type="button" disabled={busy || !adding} onClick={save}>
            {busy ? 'Saving…' : 'Add ' + count(adding, 'lead')}
          </Button>
        )}
      </footer>
    </Dialog>
  )
}
