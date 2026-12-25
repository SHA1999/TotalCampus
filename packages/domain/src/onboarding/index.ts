import type { DB } from '@campus/database'
import { runWorkflows } from '../workflow'
import { registerOnboarding } from './actions'
import { applyRetention, deliverOnboardingMessages, waitingMessages } from './delivery'

registerOnboarding()

export { onboardingWorkflow, onboardingDefinition } from './definition'
export * from './staff'
export {
  openLink,
  verifyLink,
  familyCase,
  saveFamilyDraft,
  uploadFamilyDocument,
  submitFamilyApplication,
  familyPayment,
  sandboxPayment,
  readActivation,
  finishActivation,
} from './family'
export { useKycProvider } from './checks'
export { lookUpFamily } from './matches'
export { applyRetention, deliverOnboardingMessages, waitingMessages }

const retained = new Map<string, number>()
// One pass of automation for a school, with the API's database role acting as the automation member.
export async function runAutomation(api: DB, school: string) {
  const done = await runWorkflows(api, school)
  await deliverOnboardingMessages(api, school)
  if (Date.now() - (retained.get(school) ?? 0) > 3_600_000) {
    await applyRetention(api, school)
    retained.set(school, Date.now())
  }
  return done
}
