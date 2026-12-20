import { sql, type Tx } from '@campus/database'
import { type Command } from '@campus/contracts'
import { missing } from './base'

export async function manageSettings(
  tx: Tx,
  c: Extract<Command, { action: 'template' | 'removeTemplate' | 'preference' }>,
) {
  switch (c.action) {
    case 'template':
      if (c.id) {
        if (
          !(
            await tx.execute(
              sql`UPDATE campus.templates SET name=${c.name},channel=${c.channel},subject=${c.subject},body=${c.body} WHERE id=${c.id}`,
            )
          ).rowCount
        )
          throw missing()
      } else
        await tx.execute(
          sql`INSERT INTO campus.templates(school_id,name,channel,subject,body) VALUES(campus.school_ctx(),${c.name},${c.channel},${c.subject},${c.body})`,
        )
      break
    case 'removeTemplate':
      await tx.execute(sql`DELETE FROM campus.templates WHERE id=${c.id}`)
      break
    case 'preference':
      await tx.execute(sql`INSERT INTO campus.preferences VALUES(campus.school_ctx(),${c.provider},${c.enabled},${c.retention})
 ON CONFLICT(school_id,provider) DO UPDATE SET enabled=excluded.enabled,retention=excluded.retention`)
      break
  }
  return { ok: true }
}
