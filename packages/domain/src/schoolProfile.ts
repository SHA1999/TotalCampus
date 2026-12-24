import { sql, type Tx } from '@campus/database'
import { schoolProfileCommand, type SchoolProfile } from '@campus/contracts'
import { requireAccess } from './base'
import { conflict } from './conflict'

const none: SchoolProfile = {
  address: '',
  phone: '',
  email: '',
  website: '',
  board: '',
  affiliation: '',
  version: 0,
}

export async function schoolProfile(tx: Tx): Promise<SchoolProfile> {
  const [row] = (
    await tx.execute(sql`SELECT address,phone,email,website,board,affiliation,version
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
  const values = sql`${c.address},${c.phone},${c.email},${c.website},${c.board},${c.affiliation}`
  const saved = version
    ? await tx.execute(sql`UPDATE campus.school_profiles
        SET (address,phone,email,website,board,affiliation)=(${values}),version=version+1 WHERE version=${version}`)
    : await tx.execute(sql`INSERT INTO campus.school_profiles(school_id,address,phone,email,website,board,affiliation)
        VALUES(campus.school_ctx(),${values}) ON CONFLICT DO NOTHING`)
  if (!saved.rowCount) throw conflict()
  return schoolProfile(tx)
}
