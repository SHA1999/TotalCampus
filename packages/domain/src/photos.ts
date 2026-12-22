import { randomUUID } from 'node:crypto'
import { id as validId, photoLimit, photoLookup, photoOwner, type Photos } from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { invalid, missing, Problem } from './base'
import { formatOf } from './media'
import { readObject, saveObject } from './objects'

// The database functions return only photos of people this member may see. See migration 043.
export async function photoLinks(tx: Tx, who: string[]): Promise<Photos> {
  const { rows } = await tx.execute(
    sql`SELECT key,photo FROM campus.photo_links() WHERE key=ANY(${sql.param(who)}::text[])`,
  )
  return Object.fromEntries(rows.map((x) => [String(x.key), String(x.photo)]))
}

export function findPhotos(tx: Tx, input: unknown) {
  return photoLinks(tx, photoLookup.parse(input).who)
}

async function changeable(tx: Tx, input: unknown) {
  const who = photoOwner.parse(input)
  const [target] = (
    await tx.execute(
      sql`SELECT person,allowed,campus.school_ctx() AS school FROM campus.photo_target(${who})`,
    )
  ).rows
  if (!target) throw missing()
  if (!target.allowed)
    throw new Problem(
      403,
      /^(lead|contact):/.test(who) && /^(student|guardian):/.test(String(target.person))
        ? 'This person is now on a student record. Ask the school office to change the photo there.'
        : 'Your role does not permit this action.',
    )
  return { who, school: String(target.school) }
}

export async function savePhoto(tx: Tx, input: unknown, bytes: unknown) {
  const { who, school } = await changeable(tx, input)
  if (!Buffer.isBuffer(bytes) || formatOf(bytes) !== 'image/jpeg')
    throw invalid('Choose a photo in JPG or PNG format.')
  if (bytes.length > photoLimit) throw invalid('This photo is too large. Choose a smaller one.')
  const id = randomUUID()
  const key = await saveObject(
    tx,
    { school, area: 'photos', record: id, label: school + ':' + id },
    bytes,
  )
  // Replaces the old photo. A trigger queues its stored object for deletion.
  await tx.execute(sql`SELECT campus.save_photo(${who},${id}::uuid,${bytes.length}::int,${key})`)
  return { id }
}

export async function removePhoto(tx: Tx, input: unknown) {
  const { who } = await changeable(tx, input)
  await tx.execute(sql`SELECT campus.remove_photo(${who})`)
  return { ok: true }
}

export async function readPhoto(tx: Tx, input: string) {
  const id = validId.parse(input).toLowerCase()
  const [row] = (
    await tx.execute(
      sql`SELECT campus.photo_file(${id}::uuid) AS object_key,campus.school_ctx() AS school`,
    )
  ).rows
  if (!row.object_key) throw missing()
  return readObject(row, row.school + ':' + id)
}
