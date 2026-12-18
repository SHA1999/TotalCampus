import { sql, type Tx } from '@campus/database'
import { event, missing, invalid } from './base'
import { type Command } from '@campus/contracts'
import { conflict } from './conflict'

export async function managePipeline(
  tx: Tx,
  c: Extract<Command, { action: 'deal' | 'task' | 'toggle' }>,
) {
  switch (c.action) {
    case 'deal': {
      if (c.stage === 'Lost' && !c.reason) throw invalid('Enter a reason for the lost deal.')
      const probability = c.stage === 'Won' ? 100 : c.stage === 'Lost' ? 0 : c.probability
      const result = c.id
        ? await tx.execute(
            sql`UPDATE campus.deals SET title=${c.title},amount=${c.amount},stage=${c.stage},due=${c.due},probability=${probability},reason=${c.reason},revision=revision+1 WHERE lead=${c.lead} AND id=${c.id} AND revision=${c.revision ?? 0} RETURNING id`,
          )
        : await tx.execute(
            sql`INSERT INTO campus.deals(school_id,lead,title,amount,stage,probability,due,reason) VALUES(campus.school_ctx(),${c.lead},${c.title},${c.amount},${c.stage},${probability},${c.due},${c.reason}) RETURNING id`,
          )
      if (!result.rowCount) throw conflict()
      await event(tx, c.lead, 'Deal · ' + c.stage)
      return result.rows[0]
    }
    case 'task': {
      const result = c.id
        ? await tx.execute(
            sql`UPDATE campus.tasks SET owner=${c.owner},title=${c.title},priority=${c.priority},due=${c.due} WHERE id=${c.id} AND lead=${c.lead} RETURNING id`,
          )
        : await tx.execute(
            sql`INSERT INTO campus.tasks(school_id,lead,owner,title,priority,due) VALUES(campus.school_ctx(),${c.lead},${c.owner},${c.title},${c.priority},${c.due}) RETURNING id`,
          )
      if (!result.rowCount) throw missing()
      await event(tx, c.lead, 'Task assigned · ' + c.owner)
      return result.rows[0]
    }
    case 'toggle': {
      const [r] = (
        await tx.execute(
          sql`UPDATE campus.tasks SET done=${c.done} WHERE id=${c.id} RETURNING lead`,
        )
      ).rows
      if (!r) throw missing()
      await event(tx, String(r.lead), c.done ? 'Task completed' : 'Task reopened')
      break
    }
  }
  return { ok: true }
}
