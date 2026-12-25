import { sql, type Tx } from '@campus/database'
import { event, missing, invalid, Problem } from './base'
import { type Command } from '@campus/contracts'
import { conflict } from './conflict'
import { leadWon, refuseOpenCase } from './leadCase'
import { reopenCase } from './onboarding/reopen'

// Closes the deal of a lead that was lost. A lead with a running admission case cannot be lost.
export const loseDeal = (tx: Tx, lead: string, reason: string) =>
  tx.execute(sql`UPDATE campus.deals SET stage='Lost',probability=0,reason=${reason},revision=revision+1
    WHERE lead=${lead} AND stage<>'Lost'`)

export async function managePipeline(
  tx: Tx,
  c: Extract<Command, { action: 'deal' | 'task' | 'toggle' }>,
) {
  switch (c.action) {
    case 'deal': {
      if (c.stage === 'Lost' && !c.reason) throw invalid('Enter a reason for the lost deal.')
      // Serialize conversion with concurrent submissions and admission of this lead.
      const [lead] = (
        await tx.execute(sql`SELECT stage FROM campus.enquiries WHERE id=${c.lead} FOR UPDATE`)
      ).rows
      if (!lead) throw missing()
      const [before] = (
        await tx.execute(
          sql`SELECT stage FROM campus.deals WHERE lead=${c.lead} AND id=${c.id ?? null}`,
        )
      ).rows
      if (!c.id) {
        if (lead.stage === 'Admitted')
          throw new Problem(409, 'This student has already been admitted.')
        if ((await tx.execute(sql`SELECT FROM campus.deals WHERE lead=${c.lead}`)).rowCount)
          throw new Problem(
            409,
            'This lead already has a deal. Refresh and open the existing deal.',
          )
      }
      if (before?.stage === 'Won' && c.stage !== 'Won') {
        if (lead.stage === 'Admitted')
          throw new Problem(409, 'This student has been admitted, so the deal stays Won.')
        await refuseOpenCase(tx, c.lead)
      }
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
      // A lead has one deal, so both close and reopen together.
      if (c.stage === 'Lost' && !['Admitted', 'Lost'].includes(String(lead.stage))) {
        await tx.execute(sql`UPDATE campus.enquiries SET stage='Lost',lost_reason=${c.reason},follow_up=NULL,
          version=version+1,updated=now() WHERE id=${c.lead}`)
        await event(tx, c.lead, 'Stage changed to Lost · ' + c.reason)
      }
      if (c.stage !== 'Lost' && lead.stage === 'Lost' && (!before || before.stage === 'Lost')) {
        await tx.execute(sql`UPDATE campus.enquiries SET stage='Contacted',lost_reason='',follow_up=${c.due},
          version=version+1,updated=now() WHERE id=${c.lead}`)
        await event(tx, c.lead, 'Stage changed to Contacted · deal reopened')
      }
      if (c.stage === 'Won') await leadWon(tx, c.lead)
      // Won again after its admission case was closed: the same case continues.
      if (c.stage === 'Won' && before?.stage !== 'Won') await reopenCase(tx, c.lead)
      return result.rows[0]
    }
    case 'task': {
      const result = c.id
        ? await tx.execute(
            sql`UPDATE campus.tasks SET owner=${c.owner},title=${c.title},priority=${c.priority},due=${c.due}
              WHERE id=${c.id} AND lead=${c.lead} AND revision=${c.revision ?? null} RETURNING id`,
          )
        : await tx.execute(
            sql`INSERT INTO campus.tasks(school_id,lead,owner,title,priority,due) VALUES(campus.school_ctx(),${c.lead},${c.owner},${c.title},${c.priority},${c.due}) RETURNING id`,
          )
      if (!result.rowCount) throw conflict()
      await event(tx, c.lead, 'Task assigned · ' + c.owner)
      return result.rows[0]
    }
    case 'toggle': {
      const [r] = (
        await tx.execute(sql`SELECT lead,done FROM campus.tasks WHERE id=${c.id} FOR UPDATE`)
      ).rows
      if (!r) throw missing()
      // Someone else already did the same.
      if (r.done === c.done) break
      await tx.execute(sql`UPDATE campus.tasks SET done=${c.done} WHERE id=${c.id}`)
      await event(tx, String(r.lead), c.done ? 'Task completed' : 'Task reopened')
      break
    }
  }
  return { ok: true }
}
