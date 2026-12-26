// Brings a Keycloak server in line with realm.mjs through its admin API. Safe to run again.
import { randomBytes } from 'node:crypto'
import {
  apiClientUuid,
  appClients,
  apiScopes,
  cliClient,
  clientId,
  clients,
  familyAlias,
  familyCheckClient,
  familyClient,
  familyProvider,
  realmSettings,
  rolesScope,
  serviceClient,
  serviceRoles,
  userProfile,
} from './realm.mjs'

export const realm = 'totalcampus'

function connect(url, username, password) {
  let token, until
  async function login() {
    const response = await fetch(url + '/realms/master/protocol/openid-connect/token', {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'password',
        client_id: 'admin-cli',
        username,
        password,
      }),
      signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) throw Error('Keycloak refused the administrator: HTTP ' + response.status)
    const body = await response.json()
    token = body.access_token
    until = Date.now() + (body.expires_in - 15) * 1000
  }
  return async (method, path, body, missingOk) => {
    if (!token || until < Date.now()) await login()
    const response = await fetch(url + '/admin/realms' + path, {
      method,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    })
    if (missingOk && response.status === 404) return
    const text = await response.text()
    if (!response.ok) throw Error(`Keycloak ${method} ${path}: HTTP ${response.status} ${text}`)
    return text ? JSON.parse(text) : undefined
  }
}

export async function applyRealm(options) {
  const { url, username, password, issuer, origins, backchannel, api, production, roles } = options
  const call = connect(url, username, password)
  const base = '/' + realm
  const settings = { realm, ...realmSettings(options) }
  if (await call('GET', base, undefined, true)) await call('PUT', base, settings)
  else await call('POST', '', settings)
  await call('PUT', base + '/users/profile', userProfile)

  // The scopes that put the API audience and the school roles into access tokens.
  const scopes = await call('GET', base + '/client-scopes')
  for (const { protocolMappers, ...body } of apiScopes) {
    let scope = scopes.find((s) => s.name === body.name)
    if (!scope) {
      await call('POST', base + '/client-scopes', body)
      scope = (await call('GET', base + '/client-scopes')).find((s) => s.name === body.name)
    } else await call('PUT', `${base}/client-scopes/${scope.id}`, { ...body, id: scope.id })
    const mapperPath = `${base}/client-scopes/${scope.id}/protocol-mappers/models`
    const mappers = await call('GET', mapperPath)
    for (const mapper of protocolMappers) {
      const found = mappers.find((m) => m.name === mapper.name)
      if (found) await call('PUT', mapperPath + '/' + found.id, { ...mapper, id: found.id })
      else await call('POST', mapperPath, mapper)
    }
    for (const extra of mappers.filter((m) => !protocolMappers.some((p) => p.name === m.name)))
      await call('DELETE', mapperPath + '/' + extra.id)
  }

  const find = async (name) =>
    (await call('GET', `${base}/clients?clientId=${encodeURIComponent(name)}`))[0]
  const scopeIds = new Map((await call('GET', base + '/client-scopes')).map((s) => [s.name, s.id]))
  const ids = {}
  for (const client of clients({ origins, backchannel, production })) {
    let found = await find(client.clientId)
    if (found && client.id && found.id !== client.id)
      throw Error(client.clientId + ' has an unexpected id. Remove it and run this again.')
    if (found) {
      const { defaultClientScopes, optionalClientScopes, ...body } = client
      await call('PUT', `${base}/clients/${found.id}`, { ...body, id: found.id })
    } else {
      await call('POST', base + '/clients', client)
      found = await find(client.clientId)
    }
    ids[client.clientId] = found.id
    for (const kind of ['default', 'optional']) {
      const wanted = client[kind + 'ClientScopes']
      const path = `${base}/clients/${found.id}/${kind}-client-scopes`
      const held = await call('GET', path)
      for (const s of held) if (!wanted.includes(s.name)) await call('DELETE', path + '/' + s.id)
      for (const name of wanted)
        if (!held.some((s) => s.name === name)) {
          if (!scopeIds.has(name)) throw Error('Keycloak has no client scope named ' + name)
          await call('PUT', path + '/' + scopeIds.get(name))
        }
    }
  }
  // An address that is no longer listed, or the developer client in production, may not stay behind.
  const unused = appClients.filter((app) => !origins[app]).map(clientId)
  for (const name of [...unused, ...(production ? [cliClient] : [])]) {
    const found = await find(name)
    if (found) await call('DELETE', `${base}/clients/${found.id}`)
  }

  // The family sign-in page. Keycloak hides the secret it holds, so the one in use comes from oidc.json.
  const familySecret = options.familySecret || randomBytes(32).toString('base64url')
  const providers = base + '/identity-provider/instances'
  const family = familyProvider({ web: origins.web, api, secret: familySecret })
  if (await call('GET', providers + '/' + familyAlias, undefined, true))
    await call('PUT', providers + '/' + familyAlias, family)
  else await call('POST', providers, family)

  // Every documented school role is a role of the API client.
  const rolePath = `${base}/clients/${apiClientUuid}/roles`
  let held = await call('GET', rolePath)
  for (const { name, description } of roles)
    if (!held.some((r) => r.name === name)) await call('POST', rolePath, { name, description })
  held = await call('GET', rolePath)
  await call(
    'POST',
    `${base}/client-scopes/${scopeIds.get(rolesScope)}/scope-mappings/clients/${apiClientUuid}`,
    held,
  )

  // The service account gets exactly the listed administration roles, and its tokens carry them.
  const management = await find('realm-management')
  const available = await call('GET', `${base}/clients/${management.id}/roles`)
  const wanted = available.filter((r) => serviceRoles.includes(r.name))
  if (wanted.length !== serviceRoles.length) throw Error('Keycloak lacks an administration role')
  const account = await call('GET', `${base}/clients/${ids[serviceClient]}/service-account-user`)
  for (const path of [
    `${base}/users/${account.id}/role-mappings/clients/${management.id}`,
    `${base}/clients/${ids[serviceClient]}/scope-mappings/clients/${management.id}`,
  ]) {
    const extra = (await call('GET', path)).filter((r) => !serviceRoles.includes(r.name))
    if (extra.length) await call('DELETE', path, extra)
    await call('POST', path, wanted)
  }

  // Names come from the school, so nobody is asked to fill in a profile.
  const actions = await call('GET', base + '/authentication/required-actions')
  const enabled = {
    UPDATE_PROFILE: false,
    VERIFY_PROFILE: false,
    VERIFY_EMAIL: false,
    UPDATE_PASSWORD: true,
    CONFIGURE_TOTP: true,
    delete_credential: true,
  }
  for (const action of actions)
    if (action.alias in enabled && action.enabled !== enabled[action.alias])
      await call('PUT', `${base}/authentication/required-actions/${action.alias}`, {
        ...action,
        enabled: enabled[action.alias],
      })

  const secretOf = async (name) =>
    (await call('GET', `${base}/clients/${ids[name]}/client-secret`)).value
  const apps = {}
  for (const [app, origin] of Object.entries(origins))
    apps[app] = { origin, clientId: clientId(app), secret: await secretOf(clientId(app)) }
  return {
    issuer,
    adminUrl: url + '/admin/realms/' + realm,
    apps,
    service: { clientId: serviceClient, secret: await secretOf(serviceClient) },
    family: {
      issuer: family.config.issuer,
      redirect: `${issuer}/broker/${familyAlias}/endpoint`,
      clientId: familyClient,
      secret: familySecret,
      check: { clientId: familyCheckClient, secret: await secretOf(familyCheckClient) },
    },
    apiClient: apiClientUuid,
    tokenClients: production ? [] : [cliClient],
  }
}
