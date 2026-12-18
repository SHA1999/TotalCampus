import { sql, type Tx } from '@campus/database'
export class Problem extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
export const missing = () => new Problem(404, 'Record not found for this school.')
export const denied = () => new Problem(403, 'Your role does not permit this action.')
export const invalid = (message: string) => new Problem(400, message)
export async function member(tx: Tx) {
  const [profile] = (
    await tx.execute(
      sql`SELECT user_id AS login,access_role AS role,revision FROM campus.memberships`,
    )
  ).rows
  if (!profile) throw denied()
  return profile as { login: string; role: string; revision: number }
}
export async function writable(tx: Tx, admin = false) {
  const staff = await member(tx)
  if (staff.role === 'Viewer' || (admin && staff.role !== 'Admin')) throw denied()
  return staff
}
export async function event(tx: Tx, id: string, action: string) {
  await tx.execute(sql`INSERT INTO campus.events(school_id,enquiry_id,actor,action)
 VALUES (campus.school_ctx(),${id},campus.user_ctx(),${action})`)
}
