import { sql, type DB } from '@campus/database'
import { runWorkflows } from '../workflow'
import { registerOnboarding } from './actions'
import { applyRetention, deliverOnboardingMessages, waitingMessages } from './delivery'
import { sendThanks } from '../thanks'

registerOnboarding()

export { onboardingWorkflow, onboardingDefinition } from './definition'
export * from './staff'
export {
  familyAddress,
  openLink,
  verifyLink,
  familyCase,
  saveFamilyDraft,
  uploadFamilyDocument,
  submitFamilyApplication,
  familyPayment,
  sandboxPayment,
  paidOrder,
} from './family'
export { useKycProvider } from './checks'
export { lookUpFamily } from './matches'
export { applyRetention, deliverOnboardingMessages, waitingMessages }

const retained = new Map<string, number>()
// Sends the messages of a school's admission cases, and clears old documents once an hour.
export async function sendCaseMessages(api: DB, school: string, waiting = true) {
  if (waiting) {
    await sendThanks(api, school)
    await deliverOnboardingMessages(api, school)
  }
  if (Date.now() - (retained.get(school) ?? 0) > 3_600_000) {
    await applyRetention(api, school)
    retained.set(school, Date.now())
  }
}
// Moves the cases of every school. The worker's role may list the schools; the steps themselves run
// with the API's role, acting as each school's automation member.
export async function moveCases(db: DB, api: DB) {
  const schools = (await db.execute(sql`SELECT id FROM campus.schools ORDER BY id`)).rows
  for (const { id } of schools) await runWorkflows(api, String(id))
}
