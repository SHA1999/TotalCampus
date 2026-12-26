import type { PlatformRole, Role, Permissions } from '@campus/contracts'
import { permissions, platformPermissions } from './permissions'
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
      sql`SELECT user_id AS login,access_role AS role,coalesce(profiles,ARRAY[access_role]) AS profiles,revision,
        campus.school_ctx()='platform' AS platform,campus.platform_role() AS "platformRole" FROM campus.memberships`,
    )
  ).rows
  if (!profile) throw denied()
  return {
    login: String(profile.login),
    role: profile.role as Role,
    revision: Number(profile.revision),
    permissions: profile.platformRole
      ? platformPermissions(profile.platformRole as PlatformRole, profile.profiles as Role[])
      : permissions(profile.platform ? [] : (profile.profiles as Role[])),
  }
}
export async function writable(tx: Tx, admin = false) {
  const staff = await member(tx)
  if (!(admin ? staff.permissions.crmAdmin : staff.permissions.crmWrite)) throw denied()
  return staff
}
export async function requireAccess(tx: Tx, key: Exclude<keyof Permissions, 'apps' | 'profiles'>) {
  if (!(await member(tx)).permissions[key]) throw denied()
}
export async function event(tx: Tx, id: string, action: string) {
  await tx.execute(sql`INSERT INTO campus.events(school_id,enquiry_id,actor,action)
 VALUES (campus.school_ctx(),${id},campus.user_ctx(),${action})`)
}
