// Runs one Playwright test for every use case in docs/use-cases.md.
// Use cases run in catalogue order against one fresh demo database. Later use cases build on
// records made by earlier ones, the way a school's year builds up, so run the whole file or
// filter with --test-name-pattern and accept that a filtered use case may need its predecessors.
import { before, after, afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { startCampus } from './harness.mjs'
import platform from './platform.spec.mjs'
import crm from './crm.spec.mjs'
import students from './students.spec.mjs'
import finance from './finance.spec.mjs'
import schoolDay from './school-day.spec.mjs'
import exams from './exams.spec.mjs'
import staff from './staff.spec.mjs'
import supplies from './supplies.spec.mjs'
import services from './services.spec.mjs'
import portal, { portalAccessEnd } from './portal.spec.mjs'
import family from './family.spec.mjs'
import security from './security.spec.mjs'
import learning from './learning.spec.mjs'
import phone from './phone.spec.mjs'
import children from './children.spec.mjs'
import admissions from './admissions.spec.mjs'
import onboarding from './onboarding.spec.mjs'
import enquiries from './enquiries.spec.mjs'
import access from './access.spec.mjs'
import siblings from './siblings.spec.mjs'
import owner from './owner.spec.mjs'

let campus
const tabs = []
before(
  async () => {
    campus = await startCampus()
  },
  { timeout: 240_000 },
)
after(() => campus?.stop(), { timeout: 60_000 })
afterEach(async () => {
  tabs.length = 0
  await campus.closeTabs()
})

function useCase(id, title, run) {
  test(id + ' ' + title, { timeout: 180_000 }, async () => {
    const openTab = async (options) => {
      const tab = await campus.openTab(options)
      tabs.push(tab)
      return tab
    }
    campus.errors.length = 0
    try {
      await run({ openTab, call: campus.call, seed: campus.seed })
      assert.deepEqual(campus.errors, [], 'page errors or requests that left loopback')
    } catch (e) {
      if (campus.errors.length) console.error(id, 'page errors:', campus.errors)
      mkdirSync('.local/e2e-failures', { recursive: true })
      for (const [n, tab] of tabs.entries())
        await tab.page
          .screenshot({ path: `.local/e2e-failures/${id}-${n + 1}.png`, fullPage: true })
          .catch(() => {})
      throw e
    }
  })
}

for (const area of [
  platform,
  crm,
  students,
  finance,
  schoolDay,
  exams,
  staff,
  supplies,
  services,
  portal,
  family,
  portalAccessEnd,
  security,
  learning,
  phone,
  children,
  admissions,
  onboarding,
  enquiries,
  access,
  siblings,
  owner,
])
  area(useCase)
