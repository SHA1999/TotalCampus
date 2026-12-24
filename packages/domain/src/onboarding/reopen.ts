import { sql, type Tx } from '@campus/database'
import { event, Problem } from '../base'
import { correctCase } from '../leadCase'
import { activeDefinition, instanceFor, moveTo } from '../workflow'
import { caseFacts } from './actions'
import { caseOf, settingsOf } from './common'
import { onboardingWorkflow } from './definition'

// A family that comes back gets its own case again: the same reference, form and documents, and a new
// link. Returns false when the lead has no closed case.
export async function reopenCase(tx: Tx, lead: string) {
  const [closed] = (
    await tx.execute(sql`SELECT id FROM campus.onboardings
      WHERE lead_id=${lead} AND state IN ('Cancelled','Rejected')`)
  ).rows
  if (!closed) return false
  const id = String(closed.id)
  // The workflow first, then the case, the same order as every other step.
  const instance = await instanceFor(tx, onboardingWorkflow, id, true)
  if (instance.status !== 'Cancelled')
    throw new Problem(409, 'This admission case is open already.')
  const facts = await caseFacts(tx, id)
  const { definition } = await activeDefinition(tx, onboardingWorkflow)
  await moveTo(tx, instance, definition, 'Invited', { summary: 'Opened again', kind: 'Manual' })
  const c = await caseOf(tx, id, true)
  const s = await settingsOf(tx)
  await tx.execute(sql`UPDATE campus.onboardings SET ended='',year=${facts.year},
    section_id=CASE WHEN year=${facts.year} THEN section_id END,
    prefill=CASE WHEN prefill='{}' THEN ${JSON.stringify(facts.prefill)}::jsonb ELSE prefill END,
    link_version=link_version+1,link_expires=now()+make_interval(days=>${s.linkDays}),link_shared=NULL,opened=NULL,
    code_hash=NULL,code_expires=NULL,code_attempts=0,codes_sent=0,version=version+1,updated=now() WHERE id=${id}`)
  // Files that were removed after the retention period have to be sent again.
  await tx.execute(sql`UPDATE campus.onboarding_documents SET status='Superseded',version=version+1
    WHERE onboarding_id=${id} AND purged IS NOT NULL AND status<>'Superseded'`)
  await correctCase(tx, lead, c, {
    student: String(facts.lead.student),
    guardian: String(facts.lead.guardian),
    phone: String(facts.lead.phone),
    grade: Number(facts.lead.grade),
    email: facts.email,
  })
  await event(tx, lead, 'Onboarding opened again · ' + c.reference)
  return true
}
