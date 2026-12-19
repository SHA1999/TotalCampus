'use client'
import { useState } from 'react'
import { importColumns, type ImportCommand, type ImportResult } from '@campus/contracts'
import { Button, Dialog } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '../../layouts/workspace'

// Reads a CSV file with a header row. Quoted fields may hold commas, quotes and line breaks.
export function parseCsv(text: string) {
  const rows: string[][] = []
  let row: string[] = [],
    field = '',
    quoted = false
  const source = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < source.length; i++) {
    const c = source[i]
    if (quoted) {
      if (c === '"' && source[i + 1] === '"') {
        field += '"'
        i++
      } else if (c === '"') quoted = false
      else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && source[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else field += c
  }
  if (field || row.length) rows.push([...row, field])
  const [header = [], ...body] = rows.filter((r) => r.some((cell) => cell.trim()))
  return body.map((cells) =>
    Object.fromEntries(header.map((name, i) => [name.trim(), (cells[i] ?? '').trim()])),
  )
}

const examples = {
  students:
    'student,birthDate,grade,guardian,relationship,phone,email\nAsha Pillai,2016-02-14,5,Mohan Pillai,Father,9811100003,',
  staff: 'code,name,designation,department,joined\nT-014,Farah Qureshi,Teacher,Science,2024-06-01',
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
  const { token } = useWorkspace()
  // One ID for this file, so a retried import cannot save the rows twice.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [rows, setRows] = useState<Record<string, string>[]>()
  const [file, setFile] = useState('')
  const [result, setResult] = useState<ImportResult>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const label = kind === 'students' ? 'students' : 'staff members'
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
            ' Each student is admitted through the usual admission step, which also raises the admission charge.'}
        </p>
        <details>
          <summary>Example file</summary>
          <pre>{examples[kind]}</pre>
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
