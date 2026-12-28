'use client'
import { useState } from 'react'
import {
  employmentTypes,
  importColumns,
  staffCategories,
  type ImportCommand,
  type ImportResult,
} from '@campus/contracts'
import { Button, Dialog } from '@campus/ui'
import { request } from '@campus/api-client'
import { useBranches } from '../branches/Branches'
import { useWorkspace } from '../../layouts/workspace'
import { csvRows } from '../../lib/csv'
import './finance.css'

// Reads a CSV file with a header row. Quoted fields may hold commas, quotes and line breaks.
export function parseCsv(text: string) {
  const [header = [], ...body] = csvRows(text)
  return body.map((cells) =>
    Object.fromEntries(header.map((name, i) => [name.trim(), (cells[i] ?? '').trim()])),
  )
}

const examples = {
  students:
    'student,birthDate,grade,motherName,fatherName,guardian,relationship,phone,email\nAsha Pillai,2016-02-14,5,Latha Pillai,Mohan Pillai,Mohan Pillai,Father,9811100003,',
  office:
    'student,birthDate,grade,motherName,fatherName,guardian,relationship,phone,admissionNo,section,roll,gender,bloodGroup\nAsha Pillai,2016-02-14,5,Latha Pillai,Mohan Pillai,Mohan Pillai,Father,9811100003,2021/145,A,12,Female,B+',
  staff:
    'code,name,designation,department,joined,category,employment\nT-014,Farah Qureshi,Teacher,Science,2024-06-01,Teaching,Permanent',
}

export function ImportDialog({
  kind,
  close,
  done,
}: {
  kind: ImportCommand['kind']
  close: () => void
  done: (saved: number) => void
}) {
  const { token, data } = useWorkspace()
  const branches = useBranches()
  const open = kind === 'students' ? branches.open : []
  const office = kind === 'students' && data.permissions.manageAcademics
  // One ID for this file, so a retried import cannot save the rows twice.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [rows, setRows] = useState<Record<string, string>[]>()
  const [file, setFile] = useState('')
  const [result, setResult] = useState<ImportResult>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const one = result?.valid === 1
  const label = (kind === 'students' ? 'student' : 'staff member') + (one ? '' : 's')
  const send = (body: Record<string, string>[], commit: boolean) =>
    request<ImportResult>('imports', token, { kind, rows: body, commit, requestId })

  async function choose(input: HTMLInputElement) {
    const picked = input.files?.[0]
    setResult(undefined)
    setError('')
    if (!picked) return
    if (picked.size > 1_000_000) {
      setError('Choose a CSV file under 1 MB.')
      return
    }
    const parsed = parseCsv(await picked.text())
    setFile(picked.name)
    setRequestId(crypto.randomUUID())
    if (!parsed.length) return setError('The file has no rows under its header.')
    if (parsed.length > 500) return setError('Import up to 500 rows at a time.')
    setRows(parsed)
    setBusy(true)
    try {
      setResult(await send(parsed, false))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    if (!rows || busy) return
    setBusy(true)
    setError('')
    try {
      const saved = await send(rows, true)
      done(saved.saved)
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  const ready = result && !result.errors.length && result.valid > 0
  return (
    <Dialog
      title={kind === 'students' ? 'Import students' : 'Import staff'}
      close={() => !busy && close()}
    >
      <div className="import-body">
        <p className="finance-copy">
          Choose a CSV file with a header row. Columns:{' '}
          <code>{importColumns[kind].join(', ')}</code>.
          {kind === 'students' &&
            ' Use this for students who are already at the school. No fee is raised for them. The guardian is the person the school contacts. Certificates print motherName and fatherName; write NA when a name is not available.'}
        </p>
        {office && (
          <p className="finance-copy">
            You can add any of these columns, and leave a cell empty when you don’t know it:{' '}
            <code>{importColumns.office.join(', ')}</code>. Create the sections first. Without a
            roll number, a student gets the next free one.
          </p>
        )}
        {kind === 'staff' && (
          <p className="finance-copy">
            You can add any of these columns, and leave a cell empty when you don’t know it:{' '}
            <code>
              {importColumns.staffMore
                .filter((column) => column !== 'branch' || branches.several)
                .join(', ')}
            </code>
            . Category is {staffCategories.join(' or ')}. Employment is one of{' '}
            {employmentTypes.join(', ')}.
          </p>
        )}
        {open.length > 1 && (
          <p className="finance-copy">
            Your school has several branches, so add a <code>branch</code> column with one of these
            names in every row: {open.map((b) => b.name).join(', ')}.
          </p>
        )}
        <details>
          <summary>Example file</summary>
          <pre>{office ? examples.office : examples[kind]}</pre>
        </details>
        <label className="import-file">
          CSV file
          <input
            type="file"
            accept=".csv,text/csv"
            disabled={busy}
            onChange={(event) => void choose(event.currentTarget)}
          />
        </label>
        {busy && !result && <p role="status">Checking {file}…</p>}
        {result && (
          <div role="status" className="import-summary">
            <strong>
              {result.valid} of {result.total} rows ready
            </strong>
            {result.errors.length > 0 && (
              <span> · {result.errors.length} need fixing before anything is saved</span>
            )}
          </div>
        )}
        {result && result.errors.length > 0 && (
          <div className="table-wrap finance-table import-errors">
            <table>
              <thead>
                <tr>
                  <th>Line</th>
                  <th>What to fix</th>
                </tr>
              </thead>
              <tbody>
                {result.errors.map((e) => (
                  <tr key={e.row}>
                    <td data-label="Line">{e.row}</td>
                    <td className="wrap" data-label="What to fix">
                      {e.message}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {error && <div role="alert">{error}</div>}
      </div>
      <footer>
        <Button type="button" variant="secondary" disabled={busy} onClick={close}>
          Cancel
        </Button>
        <Button type="button" disabled={!ready || busy} onClick={() => void save()}>
          {busy && result
            ? 'Importing…'
            : `Import ${result?.valid ?? ''} ${label}`.replace(/\s+/g, ' ')}
        </Button>
      </footer>
    </Dialog>
  )
}
