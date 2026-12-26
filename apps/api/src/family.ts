import { HttpException } from '@nestjs/common'
import { createHash } from 'node:crypto'
import { scoped } from '@campus/database'
import {
  codeTarget,
  consumeCode,
  equal,
  familyLogin,
  familyWays,
  hashPassword,
  identityMode,
  issueCode,
  audit,
  keycloakUsername,
  openText,
  resetPassword,
  sealText,
} from '@campus/domain'
import { sessionChoice } from '@campus/contracts'
import { db, failure } from './session'
import { provider } from './gate'
import { setFamilyPassword } from './accounts'
import { takeOnce } from './once'

// What Keycloak asked for when it sent somebody to the family page.
type Asked = { redirect: string; state: string; nonce: string; challenge: string; until: number }
type Answer = Omit<Asked, 'state'> & { subject: string }
const pageSeconds = 1800
const answerSeconds = 60

const notReady = () =>
  new HttpException('The family sign-in page is not set up yet. Ask the school office.', 503)
export function familySettings() {
  if (identityMode() !== 'keycloak')
    throw new HttpException('This demo uses the built-in sign-in.', 404)
  const { settings } = provider()
  if (!settings.family) throw notReady()
  return { family: settings.family, web: settings.apps.web!.origin }
}
const expired = () => new HttpException('This page was open too long. Start again.', 410)

// Checks Keycloak's request and returns the address of the family page that answers it.
export function askFamily(query: Record<string, string | undefined>) {
  const { family, web } = familySettings()
  if (
    query.client_id !== family.clientId ||
    query.redirect_uri !== family.redirect ||
    query.response_type !== 'code' ||
    query.code_challenge_method !== 'S256' ||
    !query.state ||
    !query.code_challenge
  )
    throw new HttpException('Start again from the sign-in page.', 400)
  const asked: Asked = {
    redirect: family.redirect,
    state: query.state,
    nonce: query.nonce ?? '',
    challenge: query.code_challenge,
    until: Date.now() + pageSeconds * 1000,
  }
  // The phone app and links from the school already say which school it is.
  const school = /@([a-z0-9-]+)$/.exec(query.login_hint ?? '')?.[1]
  const known = sessionChoice.safeParse({ school }).success
  const request = sealText('family-request', JSON.stringify(asked))
  return `${web}/family${known ? '/' + school : ''}?` + new URLSearchParams({ request })
}
export function readAsked(request: string) {
  const text = openText('family-request', request)
  const asked = text ? (JSON.parse(text) as Asked) : undefined
  if (!asked || asked.until < Date.now()) throw expired()
  return asked
}
const back = (asked: Asked, answer: Record<string, string>) =>
  asked.redirect + '?' + new URLSearchParams({ ...answer, state: asked.state })
// Somebody opened the family page but works at the school. Keycloak then shows its own form.
export const leaveFamily = (request: string) => back(readAsked(request), { error: 'access_denied' })

// The address that brings this family into Keycloak, once.
export function comeIn(asked: Asked, school: string, login: string) {
  const { state: _, ...rest } = asked
  const answer: Answer = {
    ...rest,
    subject: keycloakUsername(school, login),
    until: Date.now() + answerSeconds * 1000,
  }
  return { next: back(asked, { code: sealText('family-code', JSON.stringify(answer)) }) }
}
// Keycloak exchanges the code. Returns who it stands for.
export function redeem(body: Record<string, string | undefined>) {
  const { family } = familySettings()
  const text = body.code && openText('family-code', body.code)
  const answer = text ? (JSON.parse(text) as Answer) : undefined
  const proof = createHash('sha256')
    .update(body.code_verifier ?? '')
    .digest('base64url')
  if (
    !equal(body.client_id ?? '', family.clientId) ||
    !equal(body.client_secret ?? '', family.secret)
  )
    throw new HttpException({ error: 'invalid_client' }, 401)
  if (
    !answer ||
    answer.until < Date.now() ||
    body.grant_type !== 'authorization_code' ||
    body.redirect_uri !== answer.redirect ||
    !equal(proof, answer.challenge) ||
    !takeOnce(body.code!, answerSeconds)
  )
    throw new HttpException({ error: 'invalid_grant' }, 400)
  return { subject: answer.subject, nonce: answer.nonce, family }
}

const nobody = (school: string) => ({ school, user: '' })
// Runs with only the school in context, as before every sign-in.
export async function findFamily(school: string, who: string) {
  if (!sessionChoice.safeParse({ school }).success)
    throw new HttpException('Record not found for this school.', 404)
  try {
    return await scoped(db, nobody(school), async (tx) => ({
      ways: await familyWays(tx),
      login: who ? await familyLogin(tx, school, who) : undefined,
    }))
  } catch (err) {
    failure(err)
  }
}
type Purpose = 'Sign in' | 'Password reset'
export async function sendFamilyCode(school: string, login: string, purpose: Purpose) {
  try {
    return await scoped(db, { school, user: login }, async (tx) => {
      const to = await codeTarget(tx)
      if (to) return issueCode(tx, school, login, purpose, to)
      await audit(tx, 'Sign-in', 'Code not sent', { purpose, reason: 'No mobile number or email' })
    })
  } catch (err) {
    failure(err)
  }
}
export async function familyCodeRight(
  school: string,
  login: string,
  purpose: Purpose,
  code: string,
) {
  try {
    return await scoped(db, { school, user: login }, async (tx) => {
      const to = await codeTarget(tx)
      return !!to && (await consumeCode(tx, school, login, purpose, to, code))
    })
  } catch (err) {
    failure(err)
  }
}
// The name a family types to sign in. One Keycloak serves every school, so there it names the school.
export const shownLogin = (school: string, login: string) =>
  identityMode() === 'keycloak' ? keycloakUsername(school, login) : login
export async function givePassword(
  school: string,
  login: string,
  password: string | null,
  audited = false,
) {
  if (identityMode() === 'keycloak') {
    await setFamilyPassword(school, login, password)
    if (audited)
      await scoped(db, { school, user: login }, (tx) =>
        audit(tx, 'Account', 'Password reset with a code'),
      ).catch(failure)
  } else if (password) {
    const hashed = await hashPassword(password)
    await scoped(db, { school, user: login }, (tx) => resetPassword(tx, hashed, audited)).catch(
      failure,
    )
  }
}
