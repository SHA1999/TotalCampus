import {
  aiConnectCommand,
  aiFeatures,
  aiProviderCommand,
  aiSettingsCommand,
  type AiModel,
  type AiProvider,
  type AiSettings,
  type AiStatus,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { AiFailed, aiAdapters, type Account } from '@campus/integrations'
import { log } from '@campus/monitoring'
import { connectorReady, mayGoLive, openSealed, seal, staffOnly } from '../accounts'
import { invalid, Problem, requireAccess } from '../base'
import { conflict } from '../conflict'
import { audit } from '../security'
import { instructions } from './instructions'

type Live = Exclude<AiProvider, 'Sample'>
type Keys = Partial<Record<Live, Account>>
// Runs one database step. A provider can take a minute, so no transaction stays open while it writes.
export type Run = <T>(step: (tx: Tx) => Promise<T>) => Promise<T>

const file = (school: string) => school + '.ai'
const keys = (school: string): Keys =>
  connectorReady() ? (openSealed(file(school), file(school)) ?? {}) : {}
const save = (school: string, value: Keys) => seal(file(school), file(school), value)
const live = () => connectorReady() && mayGoLive()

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
  log.error('AI request failed', { reason: err.trouble, code: String(err.status || '') })
  return new Problem(502, troubles[err.trouble])
}

type Chosen = Pick<
  AiSettings,
  'provider' | 'model' | 'backup' | 'features' | 'guidance' | 'dailyLimit' | 'version'
>
async function chosen(tx: Tx): Promise<Chosen> {
  const [row] = (
    await tx.execute(sql`SELECT provider,model,
      CASE WHEN backup_provider IS NOT NULL THEN json_build_object('provider',backup_provider,'model',backup_model) END AS backup,
      features,guidance,daily_limit AS "dailyLimit",version FROM campus.ai_settings`)
  ).rows
  // The demo starts with sample text. A real school starts with AI off.
  const saved = (row ?? {
    provider: 'Sample',
    model: '',
    backup: null,
    features: [...aiFeatures],
    guidance: '',
    dailyLimit: 100,
    version: 0,
  }) as Chosen
  // Teachers in a real school must never mistake sample text for an answer.
  return saved.provider === 'Sample' && staffOnly() ? { ...saved, provider: null } : saved
}
export type AiRoute = { provider: AiProvider; model: string; account: Account }
// The providers to ask, in order, each with its key. There are none while AI is off.
export async function aiChoice(tx: Tx, school: string) {
  const { provider, model, backup, features, guidance } = await chosen(tx)
  const routes: AiRoute[] = []
  if (provider === 'Sample') routes.push({ provider, model: 'sample', account: { key: '' } })
  else if (provider && live()) {
    const saved = keys(school)
    for (const x of [{ provider, model }, backup])
      if (x && saved[x.provider]) routes.push({ ...x, account: saved[x.provider]! })
  }
  return { routes, features, guidance }
}
export async function aiStatus(tx: Tx, school: string): Promise<AiStatus> {
  await requireAccess(tx, 'teach')
  const { routes, features } = await aiChoice(tx, school)
  return {
    ready: routes.length > 0,
    sample: routes[0]?.provider === 'Sample',
    provider: routes[0]?.provider ?? null,
    features,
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
  const { rows: recent } = await tx.execute(sql`SELECT * FROM campus.recent_ai()`)
  return {
    ...(await chosen(tx)),
    demo: !staffOnly(),
    ready: live(),
    instructions,
    accounts: Object.entries(keys(school)).map(([provider, x]) => ({
      provider: provider as AiProvider,
      hint: '•••• ' + x.key.slice(-4),
      address: x.address ?? '',
    })),
    used: used as AiSettings['used'],
    recent: recent as unknown as AiSettings['recent'],
  }
}

// The reason is for the person who runs the server, so an administrator does not see it.
function connectable() {
  if (!staffOnly())
    throw invalid('The demo does not contact AI providers, so it cannot save a key.')
  if (live()) return
  log.error('AI is off: check TC_LIVE and TC_CONNECTOR_KEY')
  throw invalid('AI cannot be set up right now. Contact the team that looks after your system.')
}
// The saved key of one provider, for a request that an administrator makes.
export function keyFor(school: string, provider: Live): Account {
  connectable()
  const account = keys(school)[provider]
  if (!account) throw invalid('Add a key for this provider first.')
  return account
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
  return { models: await modelsOf(provider, keyFor(school, provider)) }
}
export async function disconnectAi(tx: Tx, school: string, input: unknown) {
  await requireAccess(tx, 'schoolAdmin')
  const { provider } = aiProviderCommand.parse(input)
  const { [provider]: gone, ...rest } = keys(school)
  if (!gone) return { ok: true }
  await tx.execute(sql`UPDATE campus.ai_settings SET provider=CASE WHEN provider=${provider} THEN NULL ELSE provider END,
    model=CASE WHEN provider=${provider} THEN '' ELSE model END,backup_provider=NULL,backup_model='',
    actor=campus.user_ctx(),version=version+1 WHERE provider=${provider} OR backup_provider=${provider}`)
  await audit(tx, 'Account', 'AI key removed', { provider })
  save(school, rest)
  return { ok: true }
}

export async function saveAiSettings(tx: Tx, school: string, input: unknown) {
  await requireAccess(tx, 'schoolAdmin')
  const c = aiSettingsCommand.parse(input)
  if (c.provider === 'Sample' && staffOnly())
    throw invalid('Sample text is only for the demo. Choose a provider.')
  const asks = c.provider !== null && c.provider !== 'Sample'
  const next = {
    ...c,
    model: asks ? c.model : '',
    backup: asks ? c.backup : null,
    features: aiFeatures.filter((x) => c.features.includes(x)),
  }
  const saved = keys(school)
  const old = await chosen(tx)
  // A key that can no longer be opened must not stop the other settings from being saved.
  for (const [x, before] of [
    [asks ? next : null, old],
    [next.backup, old.backup],
  ] as const)
    if (x && !saved[x.provider as Live] && x.provider !== before?.provider)
      throw invalid('Add a key for this provider first.')
  const values = (x: Omit<Chosen, 'version'>) =>
    JSON.stringify([
      [x.provider, x.model, x.backup?.provider, x.backup?.model],
      aiFeatures.filter((f) => x.features.includes(f)),
      [x.guidance, x.dailyLimit],
    ])
  if (
    old.version &&
    [c.version, c.version + 1].includes(old.version) &&
    values(old) === values(next)
  )
    return { ok: true }
  const features = sql`ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(next.features)}::jsonb))`
  const result = c.version
    ? await tx.execute(sql`UPDATE campus.ai_settings SET provider=${next.provider},model=${next.model},
        backup_provider=${next.backup?.provider ?? null},backup_model=${next.backup?.model ?? ''},
        features=${features},guidance=${next.guidance},daily_limit=${next.dailyLimit},
        actor=campus.user_ctx(),version=version+1 WHERE version=${c.version}`)
    : await tx.execute(sql`INSERT INTO campus.ai_settings(school_id,provider,model,backup_provider,backup_model,features,
        guidance,daily_limit,actor)
        VALUES(campus.school_ctx(),${next.provider},${next.model},${next.backup?.provider ?? null},
        ${next.backup?.model ?? ''},${features},${next.guidance},${next.dailyLimit},campus.user_ctx()) ON CONFLICT DO NOTHING`)
  if (!result.rowCount) throw conflict()
  return { ok: true }
}
