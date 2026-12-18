import { sql, type Tx } from '@campus/database'
import { crmCommand, sources, stages, providers, type CRM, type Provider } from '@campus/contracts'
import { event, missing, writable, member, invalid, Problem } from './base'
import { saveFile, sampleAudio } from './media'
import { staffOnly, account } from './providers'
import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
const hash = promisify(scrypt)
export async function loginCheck(tx: Tx, password: string) {
  const [row] = (await tx.execute(sql`SELECT password_hash,revision FROM campus.memberships`)).rows
  const [salt, stored] = String(row?.password_hash || 'missing:').split(':')
  const actual = (await hash(password, salt, 64)) as Buffer
  return stored.length === 128 && timingSafeEqual(actual, Buffer.from(stored, 'hex'))
    ? Number(row.revision)
    : 0
}
export async function dashboard(tx: Tx, school: string): Promise<CRM> {
  const staff = await member(tx)
  const get = async (query: ReturnType<typeof sql>) => (await tx.execute(query)).rows
  const preferences = await get(sql`SELECT * FROM campus.preferences`)
  const connections = providers.map((provider) => {
    const p = preferences.find((row) => row.provider === provider)
    return {
      provider,
      enabled: p?.enabled ?? true,
      retention: p?.retention ?? 30,
      live: !!account(school, provider),
    }
  })
  return {
    ...staff,
    staffOnly: staffOnly(),
    connections,
    team: await get(sql`SELECT * FROM campus.directory() ORDER BY name`),
    contacts: await get(sql`SELECT * FROM campus.contacts ORDER BY name`),
    orgs: await get(sql`SELECT * FROM campus.organisations ORDER BY name`),
    fields: (await get(sql`SELECT name FROM campus.custom_fields ORDER BY name`)).map(
      (r) => r.name,
    ),
    tasks: await get(
      sql`SELECT id,lead,title,owner,priority,due::text,done FROM campus.tasks ORDER BY done,due,id`,
    ),
    deals: await get(
      sql`SELECT id,lead,title,amount::float8,stage,probability,due::text,reason,revision FROM campus.deals ORDER BY due,id`,
    ),
    rules: await get(sql`SELECT * FROM campus.rules ORDER BY source`),
    templates: await get(sql`SELECT * FROM campus.templates ORDER BY name`),
    log: await get(
      sql`SELECT id,lead,actor,channel,direction,provider,destination,subject,body,status,seconds,created FROM campus.interactions ORDER BY created DESC`,
    ),
    media:
      staff.role === 'Viewer'
        ? []
        : await get(
            sql`SELECT id,lead,call_id,filename,kind,bytes,created,expires FROM campus.media WHERE expires IS NULL OR expires>now() ORDER BY created DESC`,
          ),
  } as unknown as CRM
}
async function checkAgent(tx: Tx, owner: string) {
  if (
    !(
      await tx.execute(
        sql`SELECT FROM campus.directory() WHERE login=${owner} AND active AND role<>'Viewer'`,
      )
    ).rowCount
  )
    throw invalid('Choose an active staff member.')
}
const conflict = () => new Problem(409, 'This record changed. Refresh the workspace and try again.')
export async function command(tx: Tx, input: unknown) {
  const c = crmCommand.parse(input)
  const admin = [
    'staff',
    'rule',
    'field',
    'template',
    'preference',
    'removeRule',
    'removeTemplate',
    'deleteFile',
  ]
  const me = await writable(tx, admin.includes(c.action))
  const [scope] = (await tx.execute(sql`SELECT campus.school_ctx() AS school`)).rows
  const school = String(scope.school)
  if ('owner' in c) await checkAgent(tx, c.owner)
  if (
    'lead' in c &&
    !(await tx.execute(sql`SELECT 1 FROM campus.enquiries WHERE id=${c.lead}`)).rowCount
  )
    throw missing()
  switch (c.action) {
    case 'staff': {
      if (c.login === me.login || c.login === 'staff-' + school)
        throw invalid('The current account and bootstrap account are protected.')
      const salt = randomBytes(24).toString('hex')
      const digest = c.password
        ? salt + ':' + ((await hash(c.password, salt, 64)) as Buffer).toString('hex')
        : null
      if (
        !digest &&
        !(await tx.execute(sql`SELECT FROM campus.directory() WHERE login=${c.login}`)).rowCount
      )
        throw invalid('Enter a password of at least 12 characters.')
      await tx.execute(
        sql`SELECT campus.save_staff(${c.login},${c.name},${c.role},${c.active},${digest})`,
      )
      break
    }
    case 'org': {
      const result = c.id
        ? await tx.execute(
            sql`UPDATE campus.organisations SET name=${c.name},city=${c.city},website=${c.website} WHERE id=${c.id} RETURNING id`,
          )
        : await tx.execute(
            sql`INSERT INTO campus.organisations VALUES(campus.school_ctx(),DEFAULT,${c.name},${c.city},${c.website}) RETURNING id`,
          )
      if (!result.rowCount) throw missing()
      return result.rows[0]
    }
    case 'field':
      if (['constructor', 'prototype', '__proto__'].includes(c.name))
        throw invalid('Choose another field name.')
      await tx.execute(sql`INSERT INTO campus.custom_fields VALUES(campus.school_ctx(),${c.name})`)
      break
    case 'contact': {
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
          await tx.execute(sql`INSERT INTO campus.contacts(school_id,name,phone,email,org,owner,opted,consent,fields)
  VALUES(campus.school_ctx(),${c.name},${c.phone},${c.email},${c.org},${c.owner},${c.opted},${c.consent},${fields}::jsonb) RETURNING id`)
        ).rows[0]
      const [old] = (
        await tx.execute(sql`SELECT * FROM campus.contacts WHERE id=${c.id} FOR UPDATE`)
      ).rows
      if (!old) throw missing()
      if (c.revision !== old.revision) throw conflict()
      if (old.lead && (old.phone !== c.phone || old.name !== c.name))
        throw invalid('Change guardian name or phone from Admissions.')
      await tx.execute(
        sql`UPDATE campus.contacts SET name=${c.name},phone=${c.phone},email=${c.email},org=${c.org},owner=${c.owner},opted=${c.opted},consent=${c.consent},fields=${fields}::jsonb,revision=revision+1 WHERE id=${c.id}`,
      )
      if (old.lead)
        await event(
          tx,
          String(old.lead),
          'Contact updated · ' +
            c.owner +
            ' · WhatsApp ' +
            (c.opted ? 'on' : 'off') +
            ' · recording ' +
            (c.consent ? 'on' : 'off'),
        )
      break
    }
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
                ? ['Gmail']
                : ['WhatsApp']
        ).includes(c.provider)
      )
        throw invalid('Channel and provider do not match.')
      if (!call && !c.body) throw invalid('Write a message first.')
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
    case 'upload':
      return saveFile(tx, c.lead, c.call_id, c.filename, c.kind, Buffer.from(c.base64, 'base64'))
    case 'deleteFile': {
      const [row] = (
        await tx.execute(sql`DELETE FROM campus.media WHERE id=${c.id} RETURNING lead`)
      ).rows
      if (!row) throw missing()
      await event(tx, String(row.lead), 'File deleted')
      break
    }
  }
  return { ok: true }
}
export async function markResponse(tx: Tx, lead: string) {
  await tx.execute(
    sql`UPDATE campus.contacts SET responded=coalesce(responded,now()) WHERE lead=${lead}`,
  )
}
