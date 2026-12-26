import {
  familyProvider,
  KeycloakRefused,
  KeycloakUnavailable,
  type KeycloakSettings,
} from './keycloak'

type User = { id: string; username: string; enabled: boolean; totp?: boolean }
type Role = { id: string; name: string }
export type KeycloakCredential = { id: string; type: string; createdDate?: number }
export type KeycloakEvent = {
  id: string
  time: number
  type: string
  userId?: string
  error?: string
  details?: Record<string, string>
}

// Account administration through a service account that can manage users and read events, nothing else.
export function keycloakAdmin(settings: KeycloakSettings) {
  const base = settings.adminUrl
  let cached: { token: string; until: number } | undefined
  async function send(url: string, init: RequestInit) {
    let response: Response
    try {
      response = await fetch(url, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      })
    } catch {
      throw new KeycloakUnavailable('admin')
    }
    if (response.status >= 500) throw new KeycloakUnavailable('admin')
    return response
  }
  async function token() {
    if (cached && cached.until > Date.now()) return cached.token
    const response = await send(settings.issuer + '/protocol/openid-connect/token', {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: settings.service.clientId,
        client_secret: settings.service.secret,
      }),
    })
    if (!response.ok) throw new KeycloakRefused('service_account')
    const body = (await response.json()) as { access_token: string; expires_in: number }
    cached = { token: body.access_token, until: Date.now() + (body.expires_in - 30) * 1000 }
    return cached.token
  }
  async function call(method: string, path: string, body?: unknown, missingOk = false) {
    const response = await send(base + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + (await token()),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (response.status === 401) cached = undefined
    if (!response.ok && !(missingOk && response.status === 404)) {
      const info = (await response.json().catch(() => ({}))) as Record<string, string>
      throw new KeycloakRefused(
        info.error_description || info.errorMessage || info.error || 'HTTP ' + response.status,
      )
    }
    return response
  }
  const get = async <T>(path: string) => (await (await call('GET', path)).json()) as T
  const user = (id: string) => '/users/' + encodeURIComponent(id)
  const rolePath = (id: string) =>
    user(id) + '/role-mappings/clients/' + encodeURIComponent(settings.apiClient)

  return {
    async find(username: string) {
      const [found] = await get<User[]>(
        '/users?exact=true&username=' + encodeURIComponent(username),
      )
      return found
    },
    // Creates the account, or brings its name and status in line. Returns its subject.
    async save(account: { username: string; name: string; active: boolean }) {
      const body = {
        username: account.username,
        firstName: account.name,
        enabled: account.active,
      }
      const found = await this.find(account.username)
      if (found) {
        await call('PUT', user(found.id), body)
        return found.id
      }
      // The answer names the new account in its address, which saves a search.
      const created = await call('POST', '/users', body)
      const id = created.headers.get('location')?.split('/').pop()
      return id || (await this.find(account.username))!.id
    },
    async setPassword(id: string, value: string, temporary: boolean) {
      await call('PUT', user(id) + '/reset-password', { type: 'password', value, temporary })
    },
    // The account ends up with exactly these school roles.
    async setRoles(id: string, names: string[]) {
      const held = await get<Role[]>(rolePath(id))
      const extra = held.filter((r) => !names.includes(r.name))
      const wanted = names.filter((n) => !held.some((r) => r.name === n))
      if (extra.length) await call('DELETE', rolePath(id), extra)
      if (!wanted.length) return
      const available = await get<Role[]>(rolePath(id) + '/available')
      const add = available.filter((r) => wanted.includes(r.name))
      if (add.length !== wanted.length) throw new KeycloakRefused('Unknown school role')
      await call('POST', rolePath(id), add)
    },
    async requireAction(id: string, action: string) {
      const found = await get<User & { requiredActions?: string[] }>(user(id))
      const requiredActions = [...new Set([...(found.requiredActions ?? []), action])]
      await call('PUT', user(id), { ...found, requiredActions })
    },
    // Lets this account come in through the family page.
    async linkFamily(id: string, username: string) {
      const path = user(id) + '/federated-identity'
      const held = await get<{ identityProvider: string; userId: string }[]>(path)
      const found = held.find((x) => x.identityProvider === familyProvider)
      if (found?.userId === username) return
      const link = path + '/' + familyProvider
      if (found) await call('DELETE', link)
      await call('POST', link, { userId: username, userName: username })
    },
    // Families keep the password they have, so nothing stands between it and the account.
    async clearActions(id: string) {
      await call('PUT', user(id), { ...(await get<User>(user(id))), requiredActions: [] })
    },
    async signOut(id: string) {
      await call('POST', user(id) + '/logout', undefined, true)
    },
    async endSession(sid: string) {
      await call('DELETE', '/sessions/' + encodeURIComponent(sid), undefined, true)
    },
    credentials: (id: string) => get<KeycloakCredential[]>(user(id) + '/credentials'),
    async removeCredential(id: string, credential: string) {
      await call('DELETE', user(id) + '/credentials/' + encodeURIComponent(credential))
    },
    async unlock(id: string) {
      await call('DELETE', '/attack-detection/brute-force' + user(id))
    },
    locked: async (id: string) =>
      (await get<{ disabled: boolean }>('/attack-detection/brute-force' + user(id))).disabled,
    // Accounts whose username ends with this school.
    async accounts(school: string) {
      const found: User[] = []
      for (let first = 0; ; first += 500) {
        const page = await get<User[]>(
          `/users?briefRepresentation=false&max=500&first=${first}&username=` +
            encodeURIComponent('@' + school),
        )
        found.push(...page.filter((u) => u.username.endsWith('@' + school)))
        if (page.length < 500) return found
      }
    },
    // Newest first, back to the given moment.
    async events(types: string[], since: number) {
      const found: KeycloakEvent[] = []
      const query = types.map((t) => 'type=' + t).join('&')
      for (let first = 0; first < 5000; first += 500) {
        const page = await get<KeycloakEvent[]>(`/events?${query}&max=500&first=${first}`)
        found.push(...page.filter((e) => e.time >= since))
        if (page.length < 500 || page.at(-1)!.time < since) break
      }
      return found
    },
  }
}
export type KeycloakAdmin = ReturnType<typeof keycloakAdmin>
