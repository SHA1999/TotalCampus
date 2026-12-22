import {
  aiConnectCommand,
  aiProviderCommand,
  aiSettingsCommand,
  type AiModel,
  type AiProvider,
  type AiSettings,
  type AiStatus,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { AiFailed, aiAdapters, type Account } from '@campus/integrations'
import { connectorReady, openSealed, seal, staffOnly } from '../accounts'
import { invalid, missing, Problem, requireAccess } from '../base'
import { conflict } from '../conflict'
import { audit } from '../security'

type Live = Exclude<AiProvider, 'Sample'>
type Keys = Partial<Record<Live, Account>>
// Runs one database step. A provider can take a minute, so no transaction stays open while it writes.
export type Run = <T>(step: (tx: Tx) => Promise<T>) => Promise<T>

const file = (school: string) => school + '.ai'
const keys = (school: string): Keys =>
  connectorReady() ? (openSealed(file(school), file(school)) ?? {}) : {}
const save = (school: string, value: Keys) => seal(file(school), file(school), value)
const live = () => connectorReady() && process.env.TC_LIVE === '1'

const troubles = {
  Key: 'The AI provider refused the key. An administrator can check it in School settings, under AI.',
  Model:
    'The AI provider does not accept this model. An administrator can choose another in School settings, under AI.',
  Busy: 'The AI account has reached a limit or has no credit left. Try again in a few minutes.',
  Crowded:
    'The AI provider has too many requests right now. Try again in a few minutes, or ask an administrator to choose another model.',
  Declined: 'The AI declined to write about this. Change the topic and try again.',
  Long: 'The answer was too long. Ask for fewer questions or a narrower topic.',
  Unreadable: 'The AI did not send a usable answer. Try again.',
  Down: 'The AI provider did not answer. Try again in a few minutes. If this goes on, an administrator can choose another model.',
} as const
// A 502 keeps a provider's trouble apart from a mistake in the request.
export function aiProblem(err: unknown) {
  if (!(err instanceof AiFailed)) return err
  console.error('AI request failed', err.trouble, err.status || '')
  return new Problem(502, troubles[err.trouble])
}

async function chosen(tx: Tx) {
  const [row] = (
    await tx.execute(
      sql`SELECT provider,model,daily_limit AS "dailyLimit",version FROM campus.ai_settings`,
    )
  ).rows
  // The demo starts with sample text. A real school starts with AI off.
  return (row ?? {
    provider: staffOnly() ? null : 'Sample',
    model: '',
    dailyLimit: 100,
    version: 0,
  }) as Pick<AiSettings, 'provider' | 'model' | 'dailyLimit' | 'version'>
}
// The provider to ask, with its key, or null while AI is off.
export async function aiChoice(tx: Tx, school: string) {
  const { provider, model } = await chosen(tx)
  if (!provider) return null
  if (provider === 'Sample') return { provider, model: 'sample', account: {} as Account }
  const account = live() ? keys(school)[provider] : undefined
  return account ? { provider, model, account } : null
}
export async function aiStatus(tx: Tx, school: string): Promise<AiStatus> {
  await requireAccess(tx, 'teach')
  const choice = await aiChoice(tx, school)
  return {
    ready: !!choice,
    sample: choice?.provider === 'Sample',
    provider: choice?.provider ?? null,
  }
}

export async function aiSettings(tx: Tx, school: string): Promise<AiSettings> {
  await requireAccess(tx, 'schoolAdmin')
  const [used] = (
    await tx.execute(sql`SELECT count(*) FILTER(WHERE status<>'Failed'
        AND created>=campus.school_day()::timestamp AT TIME ZONE 'Asia/Kolkata')::int AS today,
      count(*) FILTER(WHERE status<>'Failed')::int AS month,
      coalesce(sum(tokens_in),0)::float8 AS "tokensIn",coalesce(sum(tokens_out),0)::float8 AS "tokensOut"
      FROM campus.ai_runs WHERE created>=date_trunc('month',campus.school_day()::timestamp) AT TIME ZONE 'Asia/Kolkata'`)
  ).rows
  const { rows: recent } =
    await tx.execute(sql`SELECT r.id,m.display_name AS name,r.feature,r.provider,r.model,r.status,r.created
      FROM campus.ai_runs r JOIN campus.memberships m ON (m.school_id,m.user_id)=(r.school_id,r.actor)
      ORDER BY r.created DESC,r.id LIMIT 20`)
  return {
    ...(await chosen(tx)),
    canConnect: connectorReady(),
    live: live(),
    accounts: Object.entries(keys(school)).map(([provider, x]) => ({
      provider: provider as AiProvider,
      hint: '•••• ' + x.key.slice(-4),
      address: x.address ?? '',
    })),
    used: used as AiSettings['used'],
    recent: recent as unknown as AiSettings['recent'],
  }
}

function connectable() {
  if (!connectorReady())
    throw invalid(
      'This server cannot keep API keys yet. Turn on staff mode and set TC_CONNECTOR_KEY.',
    )
  if (!live()) throw invalid('This server may not contact outside services yet. Set TC_LIVE to 1.')
}
const modelsOf = async (provider: Live, account: Account): Promise<AiModel[]> => {
  try {
    return await aiAdapters[provider].models(account)
  } catch (err) {
    throw aiProblem(err instanceof AiFailed ? err : new AiFailed('Unreadable'))
  }
}

// Checks a key with its provider before keeping it.
export async function connectAi(run: Run, school: string, input: unknown) {
  await run((tx) => requireAccess(tx, 'schoolAdmin'))
  const { provider, key, address } = aiConnectCommand.parse(input)
  connectable()
  const account: Account = { key, ...(address ? { address } : {}) }
  const models = await modelsOf(provider, account)
  await run(async (tx) => {
    await requireAccess(tx, 'schoolAdmin')
    await audit(tx, 'Account', 'AI key saved', { provider })
    save(school, { ...keys(school), [provider]: account })
  })
  return { models }
}
export async function aiModels(run: Run, school: string, input: unknown) {
  await run((tx) => requireAccess(tx, 'schoolAdmin'))
  const { provider } = aiProviderCommand.parse(input)
  connectable()
  const account = keys(school)[provider]
  if (!account) throw missing()
  return { models: await modelsOf(provider, account) }
}
export async function disconnectAi(tx: Tx, school: string, input: unknown) {
  await requireAccess(tx, 'schoolAdmin')
  const { provider } = aiProviderCommand.parse(input)
  const { [provider]: gone, ...rest } = keys(school)
  if (!gone) return { ok: true }
  await tx.execute(sql`UPDATE campus.ai_settings SET provider=NULL,model='',actor=campus.user_ctx(),version=version+1
    WHERE provider=${provider}`)
  await audit(tx, 'Account', 'AI key removed', { provider })
  save(school, rest)
  return { ok: true }
}

export async function saveAiSettings(tx: Tx, school: string, input: unknown) {
  await requireAccess(tx, 'schoolAdmin')
  const c = aiSettingsCommand.parse(input)
  const model = c.provider && c.provider !== 'Sample' ? c.model : ''
  if (c.provider && c.provider !== 'Sample' && !keys(school)[c.provider])
    throw invalid('Add a key for this provider first.')
  const old = await chosen(tx)
  const same = old.provider === c.provider && old.model === model && old.dailyLimit === c.dailyLimit
  if (same && old.version && [c.version, c.version + 1].includes(old.version)) return { ok: true }
  const saved = c.version
    ? await tx.execute(sql`UPDATE campus.ai_settings SET provider=${c.provider},model=${model},daily_limit=${c.dailyLimit},
        actor=campus.user_ctx(),version=version+1 WHERE version=${c.version}`)
    : await tx.execute(sql`INSERT INTO campus.ai_settings(school_id,provider,model,daily_limit,actor)
        VALUES(campus.school_ctx(),${c.provider},${model},${c.dailyLimit},campus.user_ctx()) ON CONFLICT DO NOTHING`)
  if (!saved.rowCount) throw conflict()
  return { ok: true }
}
