import * as oidc from 'openid-client'
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose'

export type KeycloakApp = 'web' | 'crm' | 'erp' | 'lms' | 'hrms' | 'portal' | 'platform' | 'mobile'
// Written by tools/keycloak.mjs. Holds the client secrets, so it lives in the server home.
export type KeycloakSettings = {
  issuer: string
  // Where the admin API answers. Production keeps it off the public address.
  adminUrl: string
  apps: Partial<Record<KeycloakApp, { origin: string; clientId: string; secret: string }>>
  service: { clientId: string; secret: string }
  // Families sign in on a page of ours. Keycloak then asks the API who came in, as an identity provider.
  family?: {
    issuer: string
    // Where Keycloak takes the answer.
    redirect: string
    clientId: string
    secret: string
    // A client that can only check a password.
    check: { clientId: string; secret: string }
  }
  // The Keycloak id of the campus-api client, which holds the school roles.
  apiClient: string
  // Clients whose own access tokens the API accepts in an Authorization header.
  tokenClients: string[]
}
export const apiAudience = 'campus-api'
export const familyProvider = 'family'

// Keycloak refused: the credentials, the grant or the token are not good. Retrying will not help.
export class KeycloakRefused extends Error {}
// Keycloak did not answer, or answered with a fault of its own.
export class KeycloakUnavailable extends Error {}

export type Verified = {
  subject: string
  sid: string
  client: string
  roles: string[]
  // Milliseconds since 1970.
  expires: number
}
export type Grant = Verified & { refreshToken: string; actionStatus?: string }

const timeout = 8
const refusal = (err: unknown) => {
  if (err instanceof KeycloakRefused || err instanceof KeycloakUnavailable) return err
  if (err instanceof oidc.ResponseBodyError && err.status < 500)
    return new KeycloakRefused(err.error)
  if (err instanceof oidc.AuthorizationResponseError) return new KeycloakRefused(err.error)
  if (err instanceof oidc.ClientError) {
    const cause = err.cause as { status?: number } | undefined
    if (cause instanceof Response ? cause.status < 500 : err.code?.startsWith('OAUTH_JWT'))
      return new KeycloakRefused(err.code)
  }
  return new KeycloakUnavailable(err instanceof Error ? err.name : 'Unknown')
}

export function keycloak(settings: KeycloakSettings) {
  const insecure = settings.issuer.startsWith('http://')
  const configs = new Map<string, Promise<oidc.Configuration>>()
  const app = (name: KeycloakApp) => {
    const found = settings.apps[name]
    if (!found) throw new KeycloakRefused('unknown_client')
    return found
  }
  // The phone app shares the address of the shell, so it returns to a path of its own.
  const callback = (name: KeycloakApp) =>
    app(name).origin + (name === 'mobile' ? '/api/auth/app/callback' : '/api/auth/oidc/callback')
  function config(name: KeycloakApp) {
    const { clientId, secret } = app(name)
    let found = configs.get(clientId)
    if (!found) {
      found = oidc
        .discovery(
          new URL(settings.issuer),
          clientId,
          { client_secret: secret },
          oidc.ClientSecretBasic(secret),
          {
            timeout,
            execute: [
              oidc.enableNonRepudiationChecks,
              ...(insecure ? [oidc.allowInsecureRequests] : []),
            ],
          },
        )
        .catch((err) => {
          // Try again on the next request instead of remembering an outage.
          configs.delete(clientId)
          throw refusal(err)
        })
      configs.set(clientId, found)
    }
    return found
  }
  const keys = createRemoteJWKSet(new URL(settings.issuer + '/protocol/openid-connect/certs'), {
    timeoutDuration: timeout * 1000,
    cooldownDuration: 10000,
  })
  async function verify(token: string, audience: string | string[]): Promise<JWTPayload> {
    try {
      const { payload } = await jwtVerify(token, keys, {
        issuer: settings.issuer,
        audience,
        algorithms: ['RS256'],
        clockTolerance: 5,
        requiredClaims: ['iat', 'exp', 'sub'],
      })
      return payload
    } catch (err) {
      const code = (err as { code?: string }).code ?? ''
      // A key server that times out or fails is an outage. Everything else is a bad token.
      if (code === 'ERR_JWKS_TIMEOUT' || code === 'ERR_JOSE_GENERIC' || !code.startsWith('ERR_J'))
        throw new KeycloakUnavailable(code || 'keys')
      throw new KeycloakRefused(code)
    }
  }
  async function accessToken(token: string, clients: string[]): Promise<Verified> {
    const claims = await verify(token, apiAudience)
    const roles = claims.campus_roles
    if (
      claims.typ !== 'Bearer' ||
      typeof claims.azp !== 'string' ||
      !clients.includes(claims.azp) ||
      typeof claims.sid !== 'string' ||
      !claims.sub
    )
      throw new KeycloakRefused('wrong_token')
    return {
      subject: claims.sub,
      sid: claims.sid,
      client: claims.azp,
      roles: Array.isArray(roles) ? roles.map(String) : [],
      expires: claims.exp! * 1000,
    }
  }
  async function granted(name: KeycloakApp, tokens: oidc.TokenEndpointResponse): Promise<Grant> {
    if (!tokens.refresh_token) throw new KeycloakRefused('no_refresh_token')
    const verified = await accessToken(tokens.access_token, [app(name).clientId])
    return { ...verified, refreshToken: tokens.refresh_token }
  }

  return {
    settings,
    callback,
    async begin(
      name: KeycloakApp,
      options: { action?: string; switchAccount?: boolean; hint?: string; family?: boolean } = {},
    ) {
      const verifier = oidc.randomPKCECodeVerifier()
      const state = oidc.randomState()
      const nonce = oidc.randomNonce()
      const url = oidc.buildAuthorizationUrl(await config(name), {
        redirect_uri: callback(name),
        // A phone stays signed in long after the browser session at Keycloak has ended.
        scope: name === 'mobile' ? 'openid offline_access' : 'openid',
        code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
        code_challenge_method: 'S256',
        state,
        nonce,
        ...(options.action ? { kc_action: options.action } : {}),
        ...(options.switchAccount ? { prompt: 'login' } : {}),
        ...(options.hint ? { login_hint: options.hint } : {}),
        ...(options.family ? { kc_idp_hint: familyProvider } : {}),
      })
      return { url: url.href, verifier, state, nonce }
    },
    async finish(
      name: KeycloakApp,
      query: string,
      expected: { verifier: string; state: string; nonce: string },
    ): Promise<Grant> {
      try {
        const address = new URL(callback(name))
        address.search = query
        const tokens = await oidc.authorizationCodeGrant(await config(name), address, {
          pkceCodeVerifier: expected.verifier,
          expectedState: expected.state,
          expectedNonce: expected.nonce,
          idTokenExpected: true,
        })
        const grant = await granted(name, tokens)
        if (tokens.claims()?.sub !== grant.subject) throw new KeycloakRefused('subject_mismatch')
        return grant
      } catch (err) {
        throw refusal(err)
      }
    },
    async renew(name: KeycloakApp, refreshToken: string): Promise<Grant> {
      try {
        return await granted(name, await oidc.refreshTokenGrant(await config(name), refreshToken))
      } catch (err) {
        throw refusal(err)
      }
    },
    // Whether a password is right. Keycloak counts wrong ones and locks the account as on its own page.
    // 'unfinished' is a right password for an account that Keycloak wants something else from first.
    async checkPassword(
      username: string,
      password: string,
    ): Promise<'right' | 'wrong' | 'unfinished'> {
      if (!settings.family) throw new KeycloakRefused('unknown_client')
      const { clientId, secret } = settings.family.check
      const post = (path: string, body: Record<string, string>) =>
        fetch(settings.issuer + '/protocol/openid-connect/' + path, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(timeout * 1000),
          body: new URLSearchParams({ client_id: clientId, client_secret: secret, ...body }),
        }).catch((err) => {
          throw refusal(err)
        })
      const response = await post('token', { grant_type: 'password', username, password })
      if (response.status >= 500) throw new KeycloakUnavailable('password')
      const answer = (await response.json().catch(() => ({}))) as Record<string, string>
      if (response.ok) {
        // Only the answer mattered. The session it opened ends again.
        await post('logout', { refresh_token: answer.refresh_token })
        return 'right'
      }
      if (answer.error !== 'invalid_grant') throw new KeycloakRefused(answer.error)
      return /not fully set up/i.test(answer.error_description ?? '') ? 'unfinished' : 'wrong'
    },
    // Ends the single sign-on session. Keycloak then tells every other app that shares it.
    async logout(name: KeycloakApp, refreshToken: string) {
      const { clientId, secret } = app(name)
      const response = await fetch(settings.issuer + '/protocol/openid-connect/logout', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(timeout * 1000),
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: secret,
          refresh_token: refreshToken,
        }),
      }).catch((err) => {
        throw refusal(err)
      })
      if (!response.ok)
        throw response.status < 500
          ? new KeycloakRefused('logout')
          : new KeycloakUnavailable('logout')
    },
    presented: (token: string) => accessToken(token, settings.tokenClients),
    async logoutMessage(token: string) {
      const clients = Object.values(settings.apps).map((a) => a.clientId)
      const claims = await verify(token, clients)
      const events = claims.events as Record<string, unknown> | undefined
      if (
        !events?.['http://schemas.openid.net/event/backchannel-logout'] ||
        'nonce' in claims ||
        Date.now() / 1000 - claims.iat! > 300
      )
        throw new KeycloakRefused('wrong_token')
      return {
        subject: claims.sub!,
        sid: typeof claims.sid === 'string' ? claims.sid : undefined,
      }
    },
  }
}
export type Keycloak = ReturnType<typeof keycloak>
