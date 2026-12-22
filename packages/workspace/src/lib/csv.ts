// Reads delimited text into rows of cells. Quoted cells may hold the delimiter, quotes and line breaks.
export function csvRows(text: string, delimiter = ',') {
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
    } else if (c === '"' && !field.trim()) {
      quoted = true
      field = ''
    } else if (c === delimiter) {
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
  return rows.filter((r) => r.some((cell) => cell.trim()))
}

// Saves rows as a CSV that opens in Excel. A cell that Excel would run as a formula gets a leading quote.
export function saveCsv(name: string, rows: string[][]) {
  const text = rows
    .map((row) =>
      row
        .map((s) => '"' + (/^[=+@\-\t\r]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"')
        .join(','),
    )
    .join('\r\n')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' }))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 3000)
}
