import { sql, type Tx } from '@campus/database'
import { sources, stages, type Command } from '@campus/contracts'
import { missing, invalid } from './base'

export async function manageSettings(
  tx: Tx,
  c: Extract<
    Command,
    { action: 'rule' | 'removeRule' | 'template' | 'removeTemplate' | 'preference' }
  >,
) {
  switch (c.action) {
    case 'rule':
      if (!sources.some((s) => s === c.source) || !stages.some((s) => s === c.trigger_stage))
        throw invalid('Unknown source or stage.')
      await tx.execute(
        sql`INSERT INTO campus.rules VALUES(campus.school_ctx(),${c.source},${c.owner},${c.hours},${c.task},${c.trigger_stage}) ON CONFLICT(school_id,source) DO UPDATE SET owner=excluded.owner,hours=excluded.hours,task=excluded.task,trigger_stage=excluded.trigger_stage`,
      )
      break
    case 'removeRule':
      await tx.execute(sql`DELETE FROM campus.rules WHERE source=${c.source}`)
      break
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
