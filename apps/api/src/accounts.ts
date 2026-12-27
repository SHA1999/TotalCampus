import { HttpException } from '@nestjs/common'
import {
  audit,
  automation,
  auditTrail,
  endKeycloakSessions,
  endOtherSessions,
  endSession,
  importedEvents,
  importEvents,
  KeycloakRefused,
  KeycloakUnavailable,
  keycloakUsername,
  lastKeycloakEvent,
  linkIdentity,
  memberAccess,
  secureAccount,
  securityAdmin,
  securityOverview,
  ssoSessions,
  subjectOf,
  tokenState,
} from '@campus/domain'
import { log } from '@campus/monitoring'
import type { Tx } from '@campus/database'
import { actor, db, run, runAs } from './session'
import { forget, provider } from './gate'

// Account work that changes both CampusWeave and Keycloak. The database goes first: it checks the
// caller and closes access at once. If Keycloak then fails, the person stays out until a retry.
async function inKeycloak<T>(work: () => Promise<T>, saved = '') {
  try {
    return await work()
  } catch (err) {
    if (err instanceof KeycloakUnavailable)
      throw new HttpException(
        saved + 'The sign-in server did not answer. Try again in a moment.',
        503,
      )
    if (err instanceof KeycloakRefused)
      throw new HttpException(saved + 'The sign-in server refused this: ' + err.message + '.', 422)
    throw err
  }
}
const unlinked = () =>
  new HttpException('This person has no sign-in account yet. Save them in Team access.', 404)
const twoStepTypes = ['otp', 'recovery-authn-codes']

const isFamily = (profiles: string[]) =>
  !!profiles.length && profiles.every((p) => p === 'Parent' || p === 'Student')

type Within = <T>(work: (tx: Tx) => Promise<T>) => Promise<T>
// The Keycloak account of one member, in line with the membership. Its subject is recorded last.
async function provision(
  school: string,
  login: string,
  within: Within,
  before: (id: string, profiles: string[]) => Promise<void>,
  after: (tx: Tx) => Promise<void>,
) {
  const { admin, settings } = provider()
  const member = await within((tx) => memberAccess(tx, login))
  // The automation member is an administrator that nobody may sign in as.
  if (!member || login === automation(school).user)
    throw new HttpException('Record not found for this school.', 404)
  const id = await admin.save({
    username: keycloakUsername(school, login),
    name: member.name,
    active: member.active,
  })
  await admin.setRoles(id, member.profiles)
  if (settings.family && isFamily(member.profiles))
    await admin.linkFamily(id, keycloakUsername(school, login))
  await before(id, member.profiles)
  await within(async (tx) => {
    await linkIdentity(tx, login, settings.issuer, id)
    await after(tx)
  })
  return id
}

export async function saveMember(auth: string, login: string, password: string) {
  const { admin, settings } = provider()
  await inKeycloak(async () => {
    const id = await provision(
      actor(auth).school,
      login,
      (work) => run(auth, work),
      async (id, profiles) => {
        // Someone else chose this password, so staff replace it at the next sign-in. Families need not.
        if (password) await admin.setPassword(id, password, !isFamily(profiles))
        if (
          process.env.TC_REQUIRE_ADMIN_TWO_STEP === '1' &&
          profiles.includes('Admin') &&
          !(await admin.credentials(id)).some((c) => c.type === 'otp')
        )
          await admin.requireAction(id, 'CONFIGURE_TOTP')
      },
      async (tx) => {
        if (password) await audit(tx, 'Account', 'Password set by administrator', {}, login)
      },
    )
    await admin.signOut(id)
    await endKeycloakSessions(db, settings.issuer, id)
  }, 'Saved in CampusWeave, but this person cannot sign in until you save again. ')
}

const asAutomation =
  (school: string): Within =>
  (work) =>
    runAs(() => automation(school), work)
// Gives a student or parent the Keycloak account and password that belong to their sign-in, and ends
// what was open under the earlier password.
export async function setFamilyPassword(school: string, login: string, password: string | null) {
  const { admin, settings } = provider()
  await inKeycloak(async () => {
    const id = await provision(
      school,
      login,
      asAutomation(school),
      async (id) => {
        if (password) await admin.setPassword(id, password, false)
        await admin.unlock(id)
      },
      async () => undefined,
    )
    await admin.signOut(id)
    await endKeycloakSessions(db, settings.issuer, id)
  })
}
// The first administrator of a school that the owner portal added. They replace the password at once.
export async function openAdministrator(school: string, login: string, password: string) {
  const { admin } = provider()
  await inKeycloak(
    () =>
      provision(
        school,
        login,
        asAutomation(school),
        (id) => admin.setPassword(id, password, true),
        async () => undefined,
      ),
    'The school is added, but its administrator cannot sign in yet. Run pnpm auth:sync on the server. ',
  )
}
// Before a family comes in, their account must exist and be linked to the family page.
export async function readyFamily(school: string, login: string) {
  const { admin, settings } = provider()
  const within = asAutomation(school)
  await inKeycloak(async () => {
    const subject = await within((tx) => subjectOf(tx, settings.issuer, login))
    if (subject) await admin.linkFamily(subject, keycloakUsername(school, login))
    else
      await provision(
        school,
        login,
        within,
        async () => undefined,
        async () => undefined,
      )
  })
}
export async function familyPasswordRight(
  school: string,
  login: string | undefined,
  password: string,
) {
  const { admin, oidc, settings } = provider()
  return inKeycloak(async () => {
    // An unknown name takes as long as a wrong password.
    const username = keycloakUsername(school, login ?? 'nobody')
    const answer = await oidc.checkPassword(username, password)
    if (!login || answer === 'wrong') return false
    if (answer === 'right') return true
    // An administrator set this password before families could keep theirs.
    const subject = await asAutomation(school)((tx) => subjectOf(tx, settings.issuer, login))
    if (!subject) return false
    await admin.clearActions(subject)
    return (await oidc.checkPassword(username, password)) === 'right'
  })
}

export async function keycloakOverview(auth: string) {
  const me = actor(auth)
  const { admin, settings } = provider()
  const [overview, subject] = await run(auth, async (tx) => [
    await securityOverview(tx, me.session),
    await subjectOf(tx, settings.issuer, me.user),
  ])
  const credentials = await inKeycloak(async () => (subject ? admin.credentials(subject) : []))
  const changed = credentials.find((c) => c.type === 'password')?.createdDate
  return {
    ...overview,
    provider: 'keycloak' as const,
    twoStep: credentials.some((c) => c.type === 'otp'),
    pendingTwoStep: false,
    recoveryPhone: '',
    passwordChanged: changed ? new Date(changed).toISOString() : null,
  }
}
// The Keycloak id of the caller's own two-step credential, for Keycloak's own removal screen.
export async function twoStepCredential(auth: string) {
  const { admin, settings } = provider()
  const subject = await run(auth, (tx) => subjectOf(tx, settings.issuer, actor(auth).user))
  if (!subject) return
  return (await inKeycloak(() => admin.credentials(subject))).find((c) => c.type === 'otp')?.id
}

export async function endOneSession(auth: string, id: string) {
  const me = actor(auth)
  const { admin, settings } = provider()
  const [ended, sso, mine] = await run(auth, async (tx) => {
    const found = await ssoSessions(tx, { session: id })
    const current = await tokenState(tx, me.session)
    return [await endSession(tx, id, me.session), found, current?.sid] as const
  })
  forget(id)
  // Another address in this same browser shares the single sign-on session. Leave that one open.
  for (const { sid, login } of sso.filter((s) => s.sid !== mine))
    await inKeycloak(async () => {
      await admin.endSession(sid)
      const subject = await run(auth, (tx) => subjectOf(tx, settings.issuer, login))
      if (subject) await endKeycloakSessions(db, settings.issuer, subject, sid)
    }, 'Ended in CampusWeave. ')
  return ended
}
export async function endOthers(auth: string) {
  const { session } = actor(auth)
  const { admin } = provider()
  const [result, others] = await run(auth, async (tx) => {
    const found = await ssoSessions(tx, { not: session })
    return [await endOtherSessions(tx, session), found] as const
  })
  await inKeycloak(async () => {
    for (const { sid } of others) await admin.endSession(sid)
  }, 'Ended in CampusWeave. ')
  return result
}

export async function secureMember(auth: string, login: string, change: string) {
  const { admin, settings } = provider()
  const [result, subject] = await run(auth, async (tx) => [
    await secureAccount(tx, login, change),
    await subjectOf(tx, settings.issuer, login),
  ])
  if (!subject) throw unlinked()
  await inKeycloak(async () => {
    if (change === 'unlock') await admin.unlock(subject)
    if (change === 'endSessions') await admin.signOut(subject)
    if (change === 'resetTwoStep')
      for (const credential of await admin.credentials(subject))
        if (twoStepTypes.includes(credential.type))
          await admin.removeCredential(subject, credential.id)
  })
  return result
}

export async function accountList(auth: string) {
  const { session, school } = actor(auth)
  const { admin } = provider()
  const base = await run(auth, (tx) => securityAdmin(tx, session))
  return inKeycloak(async () => {
    const accounts = new Map((await admin.accounts(school)).map((u) => [u.username, u]))
    // Only an account with a recent failure can be locked, so only those are asked about.
    const failed = new Set(
      (await admin.events(['LOGIN_ERROR'], Date.now() - 900000)).map((e) => e.userId),
    )
    return {
      ...base,
      accounts: await Promise.all(
        base.accounts.map(async (a) => {
          const found = accounts.get(keycloakUsername(school, a.login))
          const locked = found && failed.has(found.id) && (await admin.locked(found.id))
          return {
            ...a,
            twoStep: !!found?.totp,
            // Keycloak says that an account is locked. It opens 15 minutes after the last failure.
            lockedUntil: locked ? new Date(Date.now() + 900000).toISOString() : null,
          }
        }),
      ),
    }
  })
}

const pulled = new Map<string, number>()
export async function auditWithKeycloak(auth: string, query: unknown) {
  const { school } = actor(auth)
  const { admin } = provider()
  // Checks the caller before anything is fetched on their behalf.
  const since = await run(auth, async (tx) => {
    await auditTrail(tx, {})
    return lastKeycloakEvent(tx)
  })
  if ((pulled.get(school) ?? 0) < Date.now() - 3000) {
    pulled.set(school, Date.now())
    try {
      const events = await admin.events(importedEvents, since - 60000)
      const names = new Map(
        events.length ? (await admin.accounts(school)).map((u) => [u.id, u.username]) : [],
      )
      await importEvents(db, school, events, names)
    } catch (err) {
      // The log itself stays readable while Keycloak is down. The next visit catches up.
      log.error('Could not read Keycloak events', { err })
    }
  }
  return run(auth, (tx) => auditTrail(tx, query))
}
