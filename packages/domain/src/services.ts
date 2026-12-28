import {
  endPlaceCommand,
  findQuery,
  id as validId,
  placeCommand,
  placeQuery,
  serviceBillCommand,
  serviceCommand,
  serviceKind,
  type Services,
  type StudentOption,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { denied, invalid, member, missing, Problem, requireAccess } from './base'
import { chargeStudents, earlierIssue, inClass } from './billing'
import { checkBranch } from './branches'
import { conflict } from './conflict'
import { digest, fiscalYear, lockLedger, schoolToday } from './ledger'

// Serialise places in a school so a route or room is never overfilled.
const lockPlaces = (tx: Tx) =>
  tx.execute(sql`SELECT pg_advisory_xact_lock(15,hashtext(campus.school_ctx()))`)
const admissionNo = sql`campus.admission_label(x.admission_no,s.own_admission_no)`

export async function services(tx: Tx, input: unknown, query: unknown): Promise<Services> {
  const { permissions: p } = await member(tx)
  if (!p.roster && !p.fees) throw denied()
  const kind = serviceKind.parse(input)
  const f = placeQuery.parse(query)
  const { rows: groups } =
    await tx.execute(sql`SELECT g.id,g.name,g.place,g.contact,g.phone,g.driver,g.branch_id AS "branchId",g.capacity,g.fee,g.gst,g.stops,g.active,g.version,
      (SELECT count(*)::int FROM campus.service_members m WHERE (m.school_id,m.group_id)=(g.school_id,g.id) AND m.ends IS NULL) AS used
    FROM campus.service_groups g WHERE g.kind=${kind} ORDER BY g.active DESC,g.place,g.name,g.id`)
  const from = sql`campus.service_members m JOIN campus.students s ON (s.school_id,s.id)=(m.school_id,m.student_id)
    JOIN campus.enrolments x ON (x.school_id,x.id)=(s.school_id,s.origin_enrolment_id)`
  const where = sql`m.kind=${kind} AND ${f.view === 'Past' ? sql`m.ends IS NOT NULL` : sql`m.ends IS NULL`}
    ${f.group ? sql`AND m.group_id=${f.group}` : sql``}
    ${f.q ? sql`AND strpos(lower(s.name||' '||${admissionNo}),${f.q.toLowerCase()})>0` : sql``}`
  const [{ total }] = (
    await tx.execute(sql`SELECT count(*)::int AS total FROM ${from} WHERE ${where}`)
  ).rows
  const { rows: places } =
    await tx.execute(sql`SELECT m.id,m.group_id AS "groupId",s.id AS "studentId",s.name AS student,
      ${admissionNo} AS "admissionNo",a.grade,campus.section_label(c.name,c.branch_id) AS section,m.stop,m.starts::text,m.ends::text,m.version
    FROM ${from}
    LEFT JOIN campus.annual_enrolments a ON (a.school_id,a.student_id)=(s.school_id,s.id) AND a.active
    LEFT JOIN campus.placements q ON (q.school_id,q.enrolment_id)=(a.school_id,a.id)
    LEFT JOIN campus.sections c ON (c.school_id,c.id)=(q.school_id,q.section_id)
    WHERE ${where} ORDER BY m.ends DESC,s.name,m.id LIMIT ${f.size} OFFSET ${f.page * f.size}`)
  const { rows: accounts } = p.payment
    ? await tx.execute(
        sql`SELECT code,name FROM campus.accounts WHERE active AND type='Income' ORDER BY code`,
      )
    : { rows: [] }
  return {
    today: await schoolToday(tx),
    groups,
    places,
    total,
    accounts,
  } as unknown as Services
}

// Students without a place, for the form.
export async function servicePupils(tx: Tx, input: unknown, query: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const kind = serviceKind.parse(input)
  const { q } = findQuery.parse(query)
  const { rows } = await tx.execute(sql`SELECT s.id,s.name,${admissionNo} AS "admissionNo",a.grade
    FROM campus.students s JOIN campus.enrolments x ON (x.school_id,x.id)=(s.school_id,s.origin_enrolment_id)
    JOIN campus.annual_enrolments a ON (a.school_id,a.student_id)=(s.school_id,s.id) AND a.active
    WHERE NOT EXISTS(SELECT FROM campus.service_members m
      WHERE (m.school_id,m.student_id)=(s.school_id,s.id) AND m.kind=${kind} AND m.ends IS NULL)
      AND strpos(lower(s.name||' '||${admissionNo}),${q.toLowerCase()})>0
    ORDER BY s.name,x.admission_no LIMIT 20`)
  return rows as unknown as StudentOption[]
}

export async function saveService(tx: Tx, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const c = serviceCommand.parse(input)
  if (c.kind === 'Hostel' ? c.stops.length : !c.stops.length)
    throw invalid(c.kind === 'Hostel' ? 'A room has no stops.' : 'Add at least one stop.')
  const names = c.stops.map((stop) => stop.name.toLowerCase())
  if (new Set(names).size !== names.length) throw invalid('Give each stop a different name.')
  const stops = JSON.stringify(c.stops)
  if (c.driver) {
    if (c.kind !== 'Transport') throw invalid('Only a bus route has a driver.')
    const known = await tx.execute(sql`SELECT 1 FROM campus.bus_drivers() WHERE login=${c.driver}`)
    if (!known.rowCount) throw invalid('Choose an active sign-in with the Driver role.')
  }
  if (c.branchId) await checkBranch(tx, c.branchId)
  await lockPlaces(tx)
  const same =
    await tx.execute(sql`SELECT 1 FROM campus.service_groups WHERE id=${c.id} AND kind=${c.kind} AND name=${c.name}
      AND place=${c.place} AND contact=${c.contact} AND phone=${c.phone} AND driver IS NOT DISTINCT FROM ${c.driver} AND branch_id IS NOT DISTINCT FROM ${c.branchId}::uuid AND capacity=${c.capacity} AND fee=${c.fee} AND gst=${c.gst}
      AND stops=${stops}::jsonb AND active=${c.active} AND version IN (${c.version},${c.version + 1})`)
  if (same.rowCount) return { id: c.id }
  const { rows: members } = await tx.execute(
    sql`SELECT stop FROM campus.service_members WHERE group_id=${c.id} AND ends IS NULL`,
  )
  if (members.length > c.capacity)
    throw new Problem(409, `${members.length} students already have a place here.`)
  if (!c.active && members.length)
    throw new Problem(409, 'End the places here before making this inactive.')
  const gone = members.find(
    (row) => c.kind === 'Transport' && !c.stops.some((s) => s.name === row.stop),
  )
  if (gone) throw new Problem(409, `A student still uses the stop ${gone.stop}.`)
  const taken = await tx.execute(sql`SELECT 1 FROM campus.service_groups WHERE kind=${c.kind}
    AND lower(name)=lower(${c.name}) AND (kind='Transport' OR lower(place)=lower(${c.place})) AND id<>${c.id}`)
  if (taken.rowCount)
    throw new Problem(
      409,
      c.kind === 'Hostel' ? 'This building already has that room.' : 'A route has this name.',
    )
  const saved = c.version
    ? await tx.execute(sql`UPDATE campus.service_groups SET name=${c.name},place=${c.place},contact=${c.contact},
        phone=${c.phone},driver=${c.driver},branch_id=${c.branchId},capacity=${c.capacity},fee=${c.fee},gst=${c.gst},stops=${stops}::jsonb,active=${c.active},version=version+1
        WHERE id=${c.id} AND kind=${c.kind} AND version=${c.version}`)
    : await tx.execute(sql`INSERT INTO campus.service_groups(school_id,id,kind,name,place,contact,phone,driver,branch_id,capacity,fee,gst,stops,active)
        VALUES(campus.school_ctx(),${c.id},${c.kind},${c.name},${c.place},${c.contact},${c.phone},${c.driver},${c.branchId},${c.capacity},${c.fee},${c.gst},
          ${stops}::jsonb,${c.active}) ON CONFLICT DO NOTHING`)
  if (!saved.rowCount) throw conflict()
  return { id: c.id }
}

export async function givePlace(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const groupId = validId.parse(key).toLowerCase()
  const c = placeCommand.parse(input)
  await lockPlaces(tx)
  const [old] = (
    await tx.execute(
      sql`SELECT group_id,student_id,stop,starts::text FROM campus.service_members WHERE id=${c.id}`,
    )
  ).rows
  if (old) {
    if (
      old.group_id !== groupId ||
      old.student_id !== c.studentId ||
      old.stop !== c.stop ||
      old.starts !== c.starts
    )
      throw new Problem(409, 'This request ID is already in use.')
    return { id: c.id }
  }
  const [group] = (
    await tx.execute(sql`SELECT kind,capacity,stops,active,(SELECT count(*)::int FROM campus.service_members m
      WHERE m.group_id=g.id AND m.ends IS NULL) AS used FROM campus.service_groups g WHERE g.id=${groupId}`)
  ).rows
  if (!group) throw missing()
  if (!group.active) throw new Problem(409, 'This is inactive. Choose another.')
  if (Number(group.used) >= Number(group.capacity)) throw new Problem(409, 'Every place is taken.')
  const stops = (group.stops as { name: string }[]).map((stop) => stop.name)
  if (group.kind === 'Transport' ? !stops.includes(c.stop) : c.stop)
    throw invalid('Choose a stop on this route.')
  const pupil = await tx.execute(
    sql`SELECT 1 FROM campus.annual_enrolments WHERE student_id=${c.studentId} AND active`,
  )
  if (!pupil.rowCount) throw missing()
  // A place starts now or in the past, so it counts against the capacity at once.
  if (c.starts > (await schoolToday(tx))) throw invalid('Choose a start date on or before today.')
  const clash =
    await tx.execute(sql`SELECT 1 FROM campus.service_members WHERE student_id=${c.studentId}
    AND kind=${group.kind} AND coalesce(ends,'infinity')>=${c.starts}::date`)
  if (clash.rowCount)
    throw new Problem(409, 'The student has another place on that date. End it first.')
  await tx.execute(sql`INSERT INTO campus.service_members(school_id,id,group_id,kind,student_id,stop,starts,actor)
    VALUES(campus.school_ctx(),${c.id},${groupId},${group.kind},${c.studentId},${c.stop},${c.starts},campus.user_ctx())`)
  return { id: c.id }
}

export async function endPlace(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const id = validId.parse(key).toLowerCase()
  const c = endPlaceCommand.parse(input)
  await lockPlaces(tx)
  const [place] = (
    await tx.execute(
      sql`SELECT starts::text,ends::text,version FROM campus.service_members WHERE id=${id}`,
    )
  ).rows
  if (!place) throw missing()
  if (place.ends === c.ends && place.version === c.version + 1) return { id }
  if (place.ends || place.version !== c.version) throw conflict()
  if (c.ends < String(place.starts) || c.ends > (await schoolToday(tx)))
    throw invalid('Choose a last day between the start date and today.')
  await tx.execute(
    sql`UPDATE campus.service_members SET ends=${c.ends},version=version+1 WHERE id=${id}`,
  )
  return { id }
}

// Bill each student who has a place now and does not already have this term's bill. The bill goes with
// the class of the financial year it is dated in, also when the student has already moved up.
export async function billService(tx: Tx, input: unknown, body: unknown) {
  await requireAccess(tx, 'payment')
  const kind = serviceKind.parse(input)
  const c = serviceBillCommand.parse(body)
  const hash = digest('service', kind, c)
  await lockPlaces(tx)
  await lockLedger(tx)
  const earlier = await earlierIssue(tx, c.requestId, hash)
  if (earlier) return earlier
  const account = await tx.execute(
    sql`SELECT 1 FROM campus.accounts WHERE code=${c.account} AND active AND type='Income'`,
  )
  if (!account.rowCount) throw invalid('Choose an active income account.')
  const year = fiscalYear(c.posted)
  const { rows } =
    await tx.execute(sql`SELECT a.id,a.student_id,g.name,g.place,g.fee,g.gst,EXISTS(SELECT FROM campus.fee_bills b
        WHERE (b.school_id,b.student_id)=(a.school_id,a.student_id) AND b.service=${kind}
        AND (b.enrolment_id=a.id OR campus.fiscal_year(b.issued)=${year})
        AND lower(b.label)=lower(${c.label}) AND b.cancel_entry IS NULL) AS billed
      FROM campus.service_members m JOIN campus.service_groups g ON (g.school_id,g.id)=(m.school_id,m.group_id)
      CROSS JOIN LATERAL (SELECT a.* FROM campus.annual_enrolments a
        WHERE (a.school_id,a.student_id)=(m.school_id,m.student_id) AND ${inClass}
        ORDER BY (a.year IS NOT DISTINCT FROM ${year}) DESC,a.active DESC,a.created DESC LIMIT 1) a
      WHERE m.kind=${kind} AND m.ends IS NULL AND g.fee>0 ORDER BY g.name,a.created,a.id`)
  if (!rows.length) throw new Problem(409, 'No student has a place with a fee.')
  const due = rows.filter((row) => !row.billed)
  if (!due.length) throw new Problem(409, `Every student already has a ${c.label} bill for this.`)
  return chargeStudents(tx, {
    ...c,
    hash,
    service: kind,
    memo: `${kind} · ${c.label}`,
    pupils: due.map((row) => ({
      id: String(row.id),
      studentId: String(row.student_id),
      items: [
        {
          name:
            kind === 'Transport'
              ? `Bus: ${row.name}`.slice(0, 80)
              : `Hostel: ${[row.place, row.name].filter(Boolean).join(' ')}`.slice(0, 80),
          account: c.account,
          amount: Number(row.fee),
          gst: Number(row.gst),
        },
      ],
    })),
  })
}
