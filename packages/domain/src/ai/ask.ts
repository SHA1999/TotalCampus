import { classTitle, firstClass, type AiFeature, type AiTrouble } from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { AiFailed, aiAdapters, type AiAsk } from '@campus/integrations'
import { log } from '@campus/monitoring'
import { denied, Problem } from '../base'
import { withGuidance } from './instructions'
import { aiChoice, aiProblem, type AiRoute, type Run } from './settings'

// What one screen asks for. Each screen has its own instructions, answer format and sample text.
export type AiTask = Omit<AiAsk, 'model'> & { sample: unknown }

// The names of preschool classes vary by country, so the model is also told the children's age.
export const classForAi = (grade: number) => {
  const age = grade - firstClass + 2
  return classTitle(grade) + (grade < 0 ? ` (preschool, ages ${age} to ${age + 1})` : '')
}

const refusals: Record<string, () => Problem> = {
  Denied: denied,
  Repeat: () => new Problem(409, 'This request was already sent. Ask again.'),
  Limit: () =>
    new Problem(
      429,
      'Your school has used all its AI requests for today. An administrator can raise the limit.',
    ),
}

// With a backup, each provider gets less time, so both can answer before the page gives up waiting.
const patience = 45000
// A second provider would decline or cut the same request too.
const final: AiTrouble[] = ['Declined', 'Long']

// Every AI feature goes through here: check the person, count the request, ask, then check the answer.
export async function askAi<T>(
  run: Run,
  school: string,
  // A try-out names its own route. Teachers get the ones the school chose.
  request: { id: string } & ({ feature: AiFeature } | { feature: 'Try-out'; route: AiRoute }),
  // Checks what this person may do, and reads what the instructions need.
  prepare: (tx: Tx) => Promise<AiTask>,
  // Turns the raw answer into a safe one. Returns null when it is not usable.
  check: (answer: unknown) => T | null,
): Promise<T> {
  const { routes, task } = await run(async (tx) => {
    const task = await prepare(tx)
    const choice = await aiChoice(tx, school)
    const routes = request.feature === 'Try-out' ? [request.route] : choice.routes
    if (!routes.length)
      throw new Problem(
        409,
        'AI is not set up for your school. An administrator can add a provider in School settings.',
      )
    if (request.feature !== 'Try-out' && !choice.features.includes(request.feature))
      throw new Problem(409, 'Your school has switched this off. An administrator can turn it on.')
    const [row] = (
      await tx.execute(sql`SELECT campus.start_ai(${request.id}::uuid,${request.feature}::text,
        ${routes[0].provider}::text,${routes[0].model}::text) AS result`)
    ).rows
    const refusal = refusals[String(row.result)]
    if (refusal) throw refusal()
    return { routes, task: { ...task, system: withGuidance(task.system, choice.guidance) } }
  })
  const { sample, ...ask } = task
  const used = { tokensIn: 0, tokensOut: 0 }
  const finish = (route: AiRoute, trouble: AiTrouble | null) =>
    run((tx) =>
      tx.execute(sql`SELECT campus.finish_ai(${request.id}::uuid,${trouble}::text,${route.provider}::text,
        ${route.model}::text,${used.tokensIn}::int,${used.tokensOut}::int)`),
    ).catch((err) => log.error('AI request not recorded', { err }))
  for (const [i, route] of routes.entries()) {
    try {
      const reply =
        route.provider === 'Sample'
          ? { answer: sample, tokensIn: 0, tokensOut: 0 }
          : await aiAdapters[route.provider].ask(route.account, {
              ...ask,
              model: route.model,
              ...(routes.length > 1 ? { patience } : {}),
            })
      used.tokensIn += reply.tokensIn
      used.tokensOut += reply.tokensOut
      const answer = check(reply.answer)
      if (answer === null) throw new AiFailed('Unreadable')
      await finish(route, null)
      return answer
    } catch (err) {
      // Anything else means that the reply did not have the shape its provider documents.
      const failed = err instanceof AiFailed ? err : new AiFailed('Unreadable')
      const problem = aiProblem(failed)
      if (i < routes.length - 1 && !final.includes(failed.trouble)) continue
      await finish(route, failed.trouble)
      throw problem
    }
  }
  throw new Error('No provider was asked')
}

// Closing tags inside the text could end the source early.
export const source = (text: string) =>
  `<source>\n${text.replace(/<\/?source>/gi, '').slice(0, 12000)}\n</source>`
