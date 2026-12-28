import { isIP } from 'node:net'
import { sql, type Tx } from '@campus/database'

// Call this in the transaction that reads the rows, so nothing leaves without an entry in the audit
// log. A new kind of download also needs its roles in campus.log_download.
export async function logDownload(
  tx: Tx,
  kind: 'Leads' | 'Lead report' | 'Rows to fix' | 'Audit log' | 'Staff report',
  rows: number,
  filters: string,
  address: string,
) {
  await tx.execute(
    sql`SELECT campus.log_download(${kind},${rows},${filters},${isIP(address) ? address : null}::inet)`,
  )
}
