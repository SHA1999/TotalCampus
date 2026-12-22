import type { LeadImportCommand, LeadImportField } from '@campus/contracts'
import { csvRows } from '@campus/workspace/lib/csv'

export type List = { name: string; headers: string[]; rows: string[][] }
// What to do with a column: a lead field, or leave it out. Several columns can go into the note.
export type Use = LeadImportField | 'skip'

const mobile = (s: string) => /^(?:\+?91|0)?[6-9]\d{9}$/.test(s.replace(/[\s().-]/g, ''))
const email = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim())

// Headers people use, checked in this order.
const names: [Use, RegExp][] = [
  ['skip', /^(s\.?\s*no\.?|sr\.?\s*(no\.?)?|sl\.?\s*(no\.?)?|serial.*|#|no\.?)$/i],
  ['email', /e-?mail/i],
  ['phone', /mobile|phone|whats\s*app|contact\s*(no|num)|^contact$|^cell|^number$|^tel/i],
  ['grade', /class|grade|standard|^std/i],
  ['student', /student|child|\b(kid|ward|son|daughter)\b/i],
  ['guardian', /parent|guardian|father|mother|contact person|name/i],
  ['note', /note|remark|comment|message|query/i],
]

export function guessUses({ headers, rows }: List): Use[] {
  const sample = rows.slice(0, 50)
  const mostly = (i: number, test: (s: string) => boolean) => {
    const cells = sample.map((r) => r[i] ?? '').filter((c) => c.trim())
    return cells.length > 0 && cells.filter(test).length > cells.length / 2
  }
  const taken = new Set<Use>()
  // "Name" beside "Father name" is the child. On its own it is the person to call.
  const parents = headers.some(
    (h) => /parent|guardian|father|mother/i.test(h) && /name|^\w+$/i.test(h),
  )
  const uses: Use[] = headers.map((header, i) => {
    const found =
      parents && /^(full )?name$/i.test(header.trim())
        ? 'student'
        : names.find(([, pattern]) => pattern.test(header.trim()))?.[0]
    const use = found ?? (mostly(i, mobile) ? 'phone' : mostly(i, email) ? 'email' : undefined)
    if (use === 'skip') return 'skip'
    // A second mobile or name column is kept in the note.
    if (!use || taken.has(use)) return header ? 'note' : 'skip'
    taken.add(use)
    return use
  })
  // Without headers, the first column of words is the name.
  if (!taken.has('guardian') && !taken.has('student')) {
    const i = headers.findIndex(
      (h, n) => !h && uses[n] === 'skip' && mostly(n, (s) => /\p{L}{2}/u.test(s)),
    )
    if (i >= 0) uses[i] = 'guardian'
  }
  return uses
}

// A first row that holds a mobile number or an email is a person, not a header.
export function toList(name: string, all: string[][]): List {
  const rows = all.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean))
  const width = Math.max(0, ...rows.map((r) => r.length))
  const person = rows[0]?.some((c) => mobile(c) || email(c) || /\d{7}/.test(c))
  const headers = person ? [] : (rows.shift() ?? [])
  return { name, headers: Array.from({ length: width }, (_, i) => headers[i] ?? ''), rows }
}

// Pasted from Excel (tabs), a CSV, or typed lines such as "Ramesh Kumar 98765 43210".
export function readText(name: string, text: string) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim())
  const count = (line: string, c: string) => line.split(c).length - 1
  const first = lines[0] ?? ''
  const delimiter = ['\t', ';', ','].sort((a, b) => count(first, b) - count(first, a))[0]
  const number = /\+?\d[\d\s().-]{8,}\d/
  // Typed lines hold a name and a number, with or without a comma between them.
  const typed =
    number.test(first) && !text.includes('"') && lines.every((l) => count(l, delimiter) <= 1)
  if (!typed) return toList(name, csvRows(text, delimiter))
  return toList(
    name,
    lines.map((l) => {
      const found = number.exec(l)
      return found
        ? [l.replace(found[0], ' ').replace(/^[\s,;:–-]+|[\s,;:–-]+$/g, ''), found[0]]
        : l.split(delimiter)
    }),
  )
}

const cellText = (v: unknown) =>
  v instanceof Date
    ? v.toISOString().slice(0, 10)
    : typeof v === 'number'
      ? // Excel keeps a mobile typed as a number whole. Its display may be shortened, its value is not.
        v.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 6 })
      : v === null || v === undefined
        ? ''
        : String(v)

export async function readFile(file: File): Promise<List> {
  if (/\.xls$/i.test(file.name))
    throw Error('This is an old Excel file. In Excel choose Save As, then Excel Workbook (.xlsx).')
  if (file.size > 3_000_000) throw Error('Choose a file under 3 MB.')
  if (/\.xlsx$/i.test(file.name)) {
    const { readSheet } = await import('read-excel-file/browser')
    const rows = await readSheet(file).catch(() => {
      throw Error('This Excel file could not be read. Save it again as .xlsx or CSV.')
    })
    return toList(
      file.name,
      rows.map((r) => r.map(cellText)),
    )
  }
  if (!/\.(csv|tsv|txt)$/i.test(file.name)) throw Error('Choose an Excel (.xlsx) or CSV file.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const decode = () => {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      return new TextDecoder('windows-1252').decode(bytes)
    }
  }
  return readText(file.name, decode())
}

export function toRows({ headers, rows }: List, uses: Use[]): LeadImportCommand['rows'] {
  return rows.map((cells) => {
    const out = { guardian: '', student: '', phone: '', email: '', grade: '' }
    const note: string[] = []
    cells.forEach((cell, i) => {
      const use = uses[i]
      if (!cell || !use || use === 'skip') return
      if (use === 'note') note.push((headers[i] ? headers[i] + ': ' : '') + cell)
      else out[use] = cell.slice(0, 500)
    })
    return { ...out, note: note.join(' · ').slice(0, 500) }
  })
}
