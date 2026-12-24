import { sql, type Tx } from '@campus/database'
import { event, missing, invalid } from './base'
import { type Command } from '@campus/contracts'
import { conflict } from './conflict'

export async function manageContacts(
  tx: Tx,
  c: Extract<Command, { action: 'org' | 'field' | 'contact' }>,
) {
  switch (c.action) {
    case 'org': {
      const result = c.id
        ? await tx.execute(
            sql`UPDATE campus.organisations SET name=${c.name},city=${c.city},website=${c.website}
              WHERE id=${c.id} AND revision=${c.revision ?? null} RETURNING id`,
          )
        : await tx.execute(
            sql`INSERT INTO campus.organisations VALUES(campus.school_ctx(),DEFAULT,${c.name},${c.city},${c.website}) RETURNING id`,
          )
      if (!result.rowCount) throw conflict()
      return result.rows[0]
    }
    case 'field':
      if (['constructor', 'prototype', '__proto__'].includes(c.name))
        throw invalid('Choose another field name.')
      await tx.execute(sql`INSERT INTO campus.custom_fields VALUES(campus.school_ctx(),${c.name})`)
      break
    case 'contact': {
      if (!c.phone && !c.email) throw invalid('Enter an email or mobile number.')
      if (!c.phone && (c.opted || c.smsOpted || c.consent))
        throw invalid('Phone consent requires a mobile number.')
      const keys = (await tx.execute(sql`SELECT name FROM campus.custom_fields`)).rows.map(
        (f) => f.name,
      )
      if (Object.keys(c.fields).some((k) => !keys.includes(k)))
        throw invalid('Unknown custom field.')
      const fields = JSON.stringify(c.fields)
      if (
        c.org &&
        !(await tx.execute(sql`SELECT FROM campus.organisations WHERE id=${c.org}`)).rowCount
      )
        throw missing()
      if (!c.id)
        return (
          await tx.execute(sql`INSERT INTO campus.contacts(school_id,name,phone,email,org,owner,opted,sms_opted,consent,fields)
  VALUES(campus.school_ctx(),${c.name},${c.phone},${c.email},${c.org},${c.owner},${c.opted},${c.smsOpted},${c.consent},${fields}::jsonb) RETURNING id`)
        ).rows[0]
      const [old] = (
        await tx.execute(sql`SELECT * FROM campus.contacts WHERE id=${c.id} FOR UPDATE`)
      ).rows
      if (!old) throw missing()
      if (c.revision !== old.revision) throw conflict()
      if (old.lead && old.owner !== c.owner) {
        const [{ opens }] = (
          await tx.execute(sql`SELECT campus.opens_lead(${c.owner},${old.lead}) AS opens`)
        ).rows
        if (!opens) throw invalid(`${c.owner} does not work at the branch of this lead.`)
      }
      if (old.lead && (old.phone !== c.phone || old.name !== c.name))
        throw invalid('Change guardian name or phone from Leads.')
      await tx.execute(
        sql`UPDATE campus.contacts SET name=${c.name},phone=${c.phone},email=${c.email},org=${c.org},owner=${c.owner},opted=${c.opted},sms_opted=${c.smsOpted},consent=${c.consent},fields=${fields}::jsonb,revision=revision+1 WHERE id=${c.id}`,
      )
      if (old.lead && old.owner !== c.owner)
        await tx.execute(sql`INSERT INTO campus.assignment_log(school_id,lead,owner,previous,reason,actor)
          VALUES(campus.school_ctx(),${old.lead},${c.owner},${old.owner},'Manual',campus.user_ctx())`)
      if (old.lead)
        await event(
          tx,
          String(old.lead),
          'Contact updated · ' +
            c.owner +
            ' · WhatsApp ' +
            (c.opted ? 'on' : 'off') +
            ' · SMS ' +
            (c.smsOpted ? 'on' : 'off') +
            ' · recording ' +
            (c.consent ? 'on' : 'off'),
        )
      break
    }
  }
  return { ok: true }
}
