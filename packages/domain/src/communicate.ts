import { sql, type Tx } from '@campus/database'
import { automationLogin, type Provider, type Command } from '@campus/contracts'
import { event, missing, invalid, Problem } from './base'
import { saveFile, sampleAudio } from './media'
import { staffOnly, account } from './accounts'
import { conflict } from './conflict'

export async function communicate(
  tx: Tx,
  c: Extract<Command, { action: 'interact' | 'call' }>,
  school: string,
) {
  switch (c.action) {
    case 'interact': {
      const [contact] = (
        await tx.execute(sql`SELECT * FROM campus.contacts WHERE lead=${c.lead} FOR UPDATE`)
      ).rows
      if (!contact) throw missing()
      const call = c.channel === 'Call',
        note = c.channel === 'Note',
        inbound = c.direction === 'Inbound'
      if (
        !(
          call
            ? ['Twilio', 'Exotel']
            : note
              ? ['Internal']
              : c.channel === 'Email'
                ? ['Gmail', 'Outlook']
                : ['WhatsApp']
        ).includes(c.provider)
      )
        throw invalid('Channel and provider do not match.')
      if (!call && !c.body) throw invalid('Write a message first.')
      if ((call || c.channel === 'WhatsApp') && !contact.phone)
        throw invalid('Add a guardian mobile number first.')
      if (c.record && (!call || !contact.consent)) throw invalid('Recording requires consent.')
      if (c.channel === 'WhatsApp' && !inbound && !contact.opted)
        throw invalid('Confirm WhatsApp opt-in on the contact first.')
      if (c.channel === 'Email' && (!contact.email || !c.subject))
        throw invalid('Add a contact email and a subject.')
      if (
        (
          await tx.execute(
            sql`SELECT FROM campus.preferences WHERE provider=${c.provider} AND NOT enabled`,
          )
        ).rowCount
      )
        throw invalid('This connector is disabled.')
      if (c.live && (note || inbound || !account(school, c.provider as Provider)))
        throw invalid('This connector is not configured for live delivery.')
      if (!c.live && !note && staffOnly()) throw invalid('Simulations are disabled in staff mode.')
      if (c.live && c.channel === 'WhatsApp') {
        if (c.subject && !/^[a-z0-9_]{1,100}$/.test(c.subject))
          throw invalid('Use the approved template name.')
        if (
          !c.subject &&
          !(
            await tx.execute(
              sql`SELECT FROM campus.interactions WHERE lead=${c.lead} AND provider='WhatsApp' AND destination=${contact.phone} AND status='Received' AND created>now()-interval '24 hours'`,
            )
          ).rowCount
        )
          throw invalid('Outside the reply window, enter a Meta-approved template name.')
      }
      const status = note
        ? 'Saved'
        : c.live
          ? 'Queued'
          : call
            ? inbound
              ? 'Ringing'
              : 'Connected'
            : inbound
              ? 'Demo received'
              : 'Demo sent'
      const result =
        await tx.execute(sql`INSERT INTO campus.interactions(school_id,id,lead,actor,channel,direction,provider,destination,subject,body,status)
 VALUES(campus.school_ctx(),${c.id},${c.lead},campus.user_ctx(),${c.channel},${c.direction},${c.provider},${note ? '' : c.channel === 'Email' ? contact.email : contact.phone},${call ? (c.record ? 'Record' : '') : c.subject},${c.body},${status})
 ON CONFLICT(school_id,id) DO NOTHING`)
      if (!result.rowCount) throw conflict()
      if (!note && !inbound && !c.live && !call) await markResponse(tx, c.lead)
      await event(tx, c.lead, note ? 'Note added' : c.provider + ' · ' + status)
      return { id: c.id }
    }
    case 'call': {
      const [row] = (
        await tx.execute(
          sql`SELECT * FROM campus.interactions WHERE id=${c.id} AND channel='Call' FOR UPDATE`,
        )
      ).rows
      if (!row) throw missing()
      if (
        staffOnly() ||
        !(
          (row.status === 'Ringing' && ['Connected', 'Missed'].includes(c.status)) ||
          (row.status === 'Connected' && c.status === 'Completed')
        )
      )
        throw conflict()
      await tx.execute(
        sql`UPDATE campus.interactions SET status=${c.status},seconds=${c.status === 'Completed' ? c.seconds : 0} WHERE id=${c.id}`,
      )
      const lead = String(row.lead)
      if (c.status === 'Completed') {
        await markResponse(tx, lead)
        if (
          row.subject === 'Record' &&
          (
            await tx.execute(
              sql`SELECT FROM campus.contacts WHERE lead=${lead} AND consent AND phone=${row.destination}`,
            )
          ).rowCount
        )
          await saveFile(tx, lead, c.id, 'demo-tone.wav', 'audio/wav', sampleAudio())
      }
      await event(tx, lead, 'Call · ' + c.status)
      break
    }
  }
  return { ok: true }
}
// Staff replied outside the CRM, so no message or call records it.
export async function markReplied(tx: Tx, lead: string) {
  const done =
    await tx.execute(sql`UPDATE campus.contacts c SET responded=now() FROM campus.enquiries e
      WHERE c.lead=${lead} AND e.id=c.lead AND c.responded IS NULL AND e.stage NOT IN ('Admitted','Lost')`)
  if (!done.rowCount) throw new Problem(409, 'This lead is not waiting for a first reply.')
  await event(tx, lead, 'First reply marked as sent')
  return { ok: true }
}
// Nothing the automation member does is the first reply that staff owe a family.
export async function markResponse(tx: Tx, lead: string) {
  await tx.execute(sql`UPDATE campus.contacts SET responded=coalesce(responded,now())
    WHERE lead=${lead} AND campus.user_ctx()<>${automationLogin}`)
}
