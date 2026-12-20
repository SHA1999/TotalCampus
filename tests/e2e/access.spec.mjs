import assert from 'node:assert/strict'
import { origin, password } from './harness.mjs'

export default function accessUseCases(useCase) {
  useCase('ACC-01', 'Add a team member with app roles', async ({ openTab }) => {
    const { page, dialog, press, closed } = await openTab()
    await press('Team access')
    await press('New member')
    await dialog.getByLabel('Full name').fill('Test Employee')
    await dialog.getByLabel('Username').fill('testemployee')
    await dialog.getByLabel('Password').fill(password)
    // Turn off the default CRM role to show that one role is required.
    await dialog.getByRole('checkbox', { name: 'CRM User', exact: true }).click()
    await press('Save team member')
    await dialog.getByText('Choose at least one app role.').waitFor()
    await dialog.getByRole('checkbox', { name: 'Employee', exact: true }).click()
    await press('Save team member')
    await closed()
    await page.getByText('Test Employee', { exact: true }).waitFor()
  })

  useCase('ACC-02', 'Sign in with a username and see only permitted apps', async ({ openTab }) => {
    const { page, button, press, signIn } = await openTab()
    await signIn('testemployee')
    await button('Open HRMS').waitFor()
    assert.equal(await page.locator('.app-card').count(), 1)
    assert.equal(await button('Open CRM').count(), 0)
    await press('Open HRMS')
    await button('Open My HR').waitFor()
    assert.equal(await button('Open Staff').count(), 0)
    await page.goBack()
    await button('Open HRMS').waitFor()
    // An address outside the member's apps shows an access message, also after a reload.
    await page.goto(origin + '/crm/tasks')
    await page.getByText(/don’t have access/).waitFor()
    await page.reload()
    await page.getByText(/don’t have access/).waitFor()
  })

  useCase('ACC-03', 'Sign out', async ({ openTab }) => {
    const { page, button, press, signIn } = await openTab()
    await signIn('testemployee')
    await button('Open HRMS').waitFor()
    await press('Switch schools')
    await press('Sign out')
    await page.reload()
    await button('Sign in').waitFor()
  })
}
