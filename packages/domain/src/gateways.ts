import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  gatewayCommand,
  gatewayConnect,
  gatewayNames,
  paymentSettingsCommand,
  type GatewayName,
  type PaymentGateway,
  type PaymentSettings,
} from '@campus/contracts'
import { home, sql, type Tx } from '@campus/database'
import {
  cashfree,
  checkGateway,
  razorpay,
  Refused,
  sandbox,
  type Account,
  type Gateway,
} from '@campus/integrations'
import { log } from '@campus/monitoring'
import { connectorReady, mayGoLive, openSealed, seal, staffOnly } from './accounts'
import { invalid, Problem, requireAccess } from './base'
import { conflict } from './conflict'
import { audit } from './security'

// The sandbox signs callbacks with a key kept beside the database.
export function sandboxSecret() {
  const path = join(home, 'payments.key')
  if (!existsSync(path)) {
    try {
      writeFileSync(path, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' })
    } catch (err) {
      if ((err as { code?: string }).code !== 'EEXIST') throw err
    }
  }
  return readFileSync(path, 'utf8').trim()
}

type Keys = Partial<Record<GatewayName, Account>>
const file = (school: string) => school + '.payments'
const keys = (school: string): Keys =>
  connectorReady() ? (openSealed(file(school), file(school)) ?? {}) : {}
const live = () => connectorReady() && mayGoLive()
const make = { Razorpay: razorpay, Cashfree: cashfree }

// One provider by name, for a payment that began there. It works after the school has moved to another
// provider, for as long as the keys are kept.
export function gatewayNamed(school: string, name: string): Gateway | undefined {
  if (name === 'Sandbox') return sandbox(sandboxSecret())
  const known = gatewayNames.find((x) => x === name)
  const saved = known && live() ? keys(school)[known] : undefined
  return saved && make[known!](saved)
}
async function chosen(tx: Tx) {
  const [row] = (
    await tx.execute(
      sql`SELECT campus.school_ctx() AS school,s.provider,coalesce(s.version,0) AS version
        FROM (SELECT 1) one LEFT JOIN campus.payment_settings s ON true`,
    )
  ).rows
  const version = Number(row.version)
  return {
    school: String(row.school),
    version,
    // The demo starts with the sandbox. In a real school it would mark bills as paid without any money,
    // so online payment is off there until an administrator chooses.
    provider: (version ? row.provider : staffOnly() ? null : 'Sandbox') as PaymentGateway | null,
  }
}
// The provider that new payments use, or nothing while the school takes fees at its office only.
export async function paymentGateway(tx: Tx) {
  const { school, provider } = await chosen(tx)
  return provider ? gatewayNamed(school, provider) : undefined
}
export async function gatewayOf(tx: Tx, name: string) {
  return gatewayNamed((await chosen(tx)).school, name)
}
// Puts a provider's trouble into words that a family or the office can act on.
export async function askGateway<T>(ask: () => Promise<T>) {
  try {
    return await ask()
  } catch (err) {
    log.error('Payment provider failed', { err })
    throw new Problem(
      502,
      err instanceof Refused
        ? 'The payment provider refused this request. The school can check its account.'
        : 'The payment provider did not answer. Try again in a few minutes.',
    )
  }
}

const hint = (provider: GatewayName, c: Account) => {
  const id = provider === 'Razorpay' ? c.keyId : c.appId
  return '•••• ' + id.slice(-4)
}
export async function paymentSettings(tx: Tx): Promise<PaymentSettings> {
  await requireAccess(tx, 'schoolAdmin')
  const { school, provider, version } = await chosen(tx)
  const { rows: recent } =
    await tx.execute(sql`SELECT gateway,count(*)::int AS paid,sum(amount)::float8 AS amount
      FROM campus.payment_orders WHERE status='Paid' AND paid>now()-interval '30 days' GROUP BY 1 ORDER BY 1`)
  const { rows: heard } = await tx.execute(
    sql`SELECT gateway,max(received)::text AS at FROM campus.gateway_events GROUP BY 1 ORDER BY 1`,
  )
  return {
    provider,
    version,
    demo: !staffOnly(),
    ready: live(),
    accounts: Object.entries(keys(school)).map(([name, c]) => ({
      provider: name as GatewayName,
      hint: hint(name as GatewayName, c),
      live: make[name as GatewayName](c).live,
    })),
    recent: recent as PaymentSettings['recent'],
    heard: heard as PaymentSettings['heard'],
  }
}

function connectable() {
  if (!staffOnly())
    throw invalid('The demo does not contact payment providers, so it cannot save keys.')
  if (live()) return
  // The reason is for the person who runs the server.
  log.error('Payments are off: check TC_LIVE and TC_CONNECTOR_KEY')
  throw invalid(
    'Payments cannot be set up right now. Contact the team that looks after your system.',
  )
}
type Run = <T>(step: (tx: Tx) => Promise<T>) => Promise<T>
// Tries the keys with the provider before keeping them. No transaction stays open meanwhile.
export async function connectGateway(run: Run, school: string, input: unknown) {
  await run((tx) => requireAccess(tx, 'schoolAdmin'))
  const { provider, ...account } = gatewayConnect.parse(input)
  connectable()
  try {
    await checkGateway(provider, account)
  } catch (err) {
    if (err instanceof Refused)
      throw invalid(
        provider + ' did not accept these keys. Nothing was saved. Check them and try again.',
      )
    throw new Problem(502, provider + ' did not answer. Nothing was saved. Try again shortly.')
  }
  await run(async (tx) => {
    await requireAccess(tx, 'schoolAdmin')
    await audit(tx, 'Account', 'Payment keys saved', { provider })
    seal(file(school), file(school), { ...keys(school), [provider]: account })
  })
  return { ok: true }
}
export async function disconnectGateway(tx: Tx, school: string, input: unknown) {
  await requireAccess(tx, 'schoolAdmin')
  const { provider } = gatewayCommand.parse(input)
  const { [provider]: gone, ...rest } = keys(school)
  if (!gone) return { ok: true }
  await tx.execute(sql`UPDATE campus.payment_settings SET provider=NULL,actor=campus.user_ctx(),version=version+1
    WHERE provider=${provider}`)
  await audit(tx, 'Account', 'Payment keys removed', { provider })
  seal(file(school), file(school), rest)
  return { ok: true }
}
export async function savePaymentSettings(tx: Tx, input: unknown) {
  await requireAccess(tx, 'schoolAdmin')
  const { provider, version } = paymentSettingsCommand.parse(input)
  const now = await chosen(tx)
  if (provider && provider !== 'Sandbox' && !gatewayNamed(now.school, provider))
    throw invalid('Add the keys for this provider first.')
  if (now.version && [version, version + 1].includes(now.version) && now.provider === provider)
    return { ok: true }
  const saved = version
    ? await tx.execute(sql`UPDATE campus.payment_settings SET provider=${provider},actor=campus.user_ctx(),version=version+1
        WHERE version=${version}`)
    : await tx.execute(sql`INSERT INTO campus.payment_settings(school_id,provider,actor)
        VALUES(campus.school_ctx(),${provider},campus.user_ctx()) ON CONFLICT DO NOTHING`)
  if (!saved.rowCount) throw conflict()
  return { ok: true }
}
