// One cell of a file with a header row, whatever the case or spacing of the column name.
export const cell = (row: Record<string, string>, key: string) => {
  const found = Object.keys(row).find(
    (k) => k.trim().toLowerCase().replace(/[\s_]/g, '') === key.toLowerCase(),
  )
  return found ? row[found].trim() : ''
}
// Accepts 2014-06-30, 30/06/2014 and 30-06-2014.
export function csvDate(value: string) {
  const local = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(value)
  const iso = local
    ? `${local[3]}-${local[2].padStart(2, '0')}-${local[1].padStart(2, '0')}`
    : value
  const [y, m, d] = iso.split('-').map(Number)
  const day = new Date(Date.UTC(y, m - 1, d))
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && day.getUTCDate() === d && day.getUTCMonth() === m - 1
    ? iso
    : ''
}
