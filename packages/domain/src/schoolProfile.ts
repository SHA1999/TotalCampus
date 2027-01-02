import { randomUUID } from 'node:crypto'
import { sql, type DB, type Tx } from '@campus/database'
import {
  id as validId,
  logoLimit,
  schoolProfileCommand,
  type SchoolProfile,
} from '@campus/contracts'
import { invalid, missing, requireAccess } from './base'
import { conflict } from './conflict'
import { formatOf } from './media'
import { readObject, saveObject } from './objects'

const columns = sql`address,phone,email,website,board,affiliation,gstin,own_admission_numbers,shared_class_teachers,parents_help_to,certificate_parents`
const none: SchoolProfile = {
  address: '',
  phone: '',
  email: '',
  website: '',
  board: '',
  affiliation: '',
  gstin: '',
  ownAdmissionNumbers: true,
  sharedClassTeachers: false,
  parentsHelpTo: 5,
  certificateParents: 'Both',
  version: 0,
}

export async function schoolProfile(tx: Tx): Promise<SchoolProfile> {
  const [row] = (
    await tx.execute(sql`SELECT address,phone,email,website,board,affiliation,gstin,
        own_admission_numbers AS "ownAdmissionNumbers",shared_class_teachers AS "sharedClassTeachers",
        parents_help_to AS "parentsHelpTo",certificate_parents AS "certificateParents",version
      FROM campus.school_profiles`)
  ).rows
  return (row as SchoolProfile | undefined) ?? none
}

export async function saveSchoolProfile(tx: Tx, input: unknown) {
  await requireAccess(tx, 'schoolAdmin')
  const { version, ...c } = schoolProfileCommand.parse(input)
  const old = await schoolProfile(tx)
  // A retry finds its own change already saved.
  const same = (Object.keys(c) as (keyof typeof c)[]).every((key) => c[key] === old[key])
  if (same && [version, version + 1].includes(old.version)) return old
  const values = sql`${c.address},${c.phone},${c.email},${c.website},${c.board},${c.affiliation},
    ${c.gstin},${c.ownAdmissionNumbers},${c.sharedClassTeachers},${c.parentsHelpTo}::int,${c.certificateParents}`
  const saved = version
    ? await tx.execute(sql`UPDATE campus.school_profiles
        SET (${columns})=(${values}),version=version+1 WHERE version=${version}`)
    : await tx.execute(sql`INSERT INTO campus.school_profiles(school_id,${columns})
        VALUES(campus.school_ctx(),${values}) ON CONFLICT DO NOTHING`)
  if (!saved.rowCount) throw conflict()
  return schoolProfile(tx)
}

export async function logoId(tx: Tx): Promise<string | null> {
  const [row] = (await tx.execute(sql`SELECT id FROM campus.school_logos`)).rows
  return row ? String(row.id) : null
}

export async function saveLogo(tx: Tx, bytes: unknown) {
  await requireAccess(tx, 'schoolAdmin')
  if (!Buffer.isBuffer(bytes) || formatOf(bytes) !== 'image/png')
    throw invalid('Choose a logo in PNG or JPG format.')
  if (bytes.length > logoLimit) throw invalid('This logo is too large. Choose a simpler one.')
  const id = randomUUID()
  const [{ school }] = (await tx.execute(sql`SELECT campus.school_ctx() AS school`)).rows
  const key = await saveObject(
    tx,
    { school: String(school), area: 'logos', record: id, label: `${school}:logo:${id}` },
    bytes,
  )
  // Replaces the old logo. A trigger queues its stored object for deletion.
  await tx.execute(sql`INSERT INTO campus.school_logos(school_id,id,bytes,object_key,actor)
    VALUES(campus.school_ctx(),${id},${bytes.length},${key},campus.user_ctx())
    ON CONFLICT(school_id) DO UPDATE SET id=excluded.id,bytes=excluded.bytes,object_key=excluded.object_key,actor=excluded.actor`)
  return { id }
}

export async function removeLogo(tx: Tx) {
  await requireAccess(tx, 'schoolAdmin')
  await tx.execute(sql`DELETE FROM campus.school_logos`)
  return { ok: true }
}

export async function readLogo(tx: Tx, input: string) {
  const id = validId.parse(input).toLowerCase()
  const [row] = (
    await tx.execute(sql`SELECT object_key,school_id FROM campus.school_logos WHERE id=${id}`)
  ).rows
  if (!row) throw missing()
  return readObject(row, `${row.school_id}:logo:${id}`)
}

// For the sign-in page, where nobody has signed in yet. A changed logo has a new id, so a kept one is
// never out of date.
const kept = new Map<string, Buffer>()
export async function signInLogo(db: DB, school?: string) {
  const [row] = (await db.execute(sql`SELECT * FROM campus.sign_in_logo(${school ?? null})`)).rows
  if (!row) return
  const id = String(row.id)
  const known = kept.get(id)
  if (known) return known
  const logo = await readObject(row, `${row.school_id}:logo:${id}`)
  if (kept.size >= 20) kept.delete(kept.keys().next().value!)
  kept.set(id, logo)
  return logo
}
