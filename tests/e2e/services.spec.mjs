import assert from 'node:assert/strict'
import { password } from './harness.mjs'

async function erp(openTab, section) {
  const tab = await openTab()
  await tab.app('ERP')
  await tab.open(section)
  return tab
}
// Picks the first student offered and returns the name.
async function firstStudent({ page, dialog }) {
  await dialog.getByRole('combobox', { name: 'Student' }).click()
  const option = page.getByRole('option').first()
  const name = (await option.innerText()).split(',')[0].trim()
  await option.click()
  return name
}

export default function serviceUseCases(useCase) {
  useCase('SVC-01', 'Set up a bus route with stops', async ({ openTab }) => {
    const { page, dialog, press, button, closed, alert, row } = await erp(openTab, 'Transport')
    const stop = (n) => dialog.getByRole('group', { name: 'Stop ' + n })
    await button('New route').press('Enter')
    await dialog.getByLabel('Route name').fill('North route')
    await dialog.getByLabel('Vehicle number').fill('TS 00 AB 1234')
    await dialog.getByLabel('Seats').fill('1')
    await dialog.getByLabel('Fee for each bill').fill('1500')
    await stop(1).getByLabel('Stop', { exact: true }).fill('Lake View')
    await stop(1).getByLabel('Pickup', { exact: true }).fill('07:30')
    // A time is typed the way people write it, or picked from the clock.
    const drop = stop(1).getByLabel('Drop', { exact: true })
    await drop.fill('3:45')
    await drop.press('Tab')
    assert.equal(await drop.inputValue(), '3:45 PM')
    await stop(1).getByRole('button', { name: 'Choose drop' }).click()
    const clock = page.getByRole('dialog', { name: 'Drop clock' })
    await clock.getByRole('button', { name: '2', exact: true }).click()
    await clock.getByRole('button', { name: '50', exact: true }).click()
    assert.equal(await drop.inputValue(), '2:50 PM')
    await clock.getByRole('button', { name: 'Done' }).click()
    await clock.waitFor({ state: 'detached' })
    await drop.fill('15:45')
    await press('Add stop')
    await stop(2).getByLabel('Stop', { exact: true }).fill('Lake view')
    await stop(2).getByLabel('Pickup', { exact: true }).fill('07:40')
    await stop(2).getByLabel('Drop', { exact: true }).fill('15:35')
    await press('Save route')
    await alert('different name')
    await stop(2).getByLabel('Stop', { exact: true }).fill('Old Market')
    await press('Save route')
    await closed()
    await press('Routes')
    await row('North route').waitFor()
  })

  useCase('SVC-02', 'Give a student a bus place and bill the riders', async ({ openTab }) => {
    const tab = await erp(openTab, 'Transport')
    const { page, dialog, press, choose, closed, row, open } = tab
    await press('Add student')
    const rider = await firstStudent(tab)
    await choose(dialog, 'Stop', 'Old Market, 07:40')
    await dialog.getByRole('button', { name: 'Add student' }).click()
    await closed()
    await row(rider).getByText('Old Market').waitFor()
    await press('Routes')
    await row('North route').getByText('1 of 1').waitFor()
    await press('Issue bills')
    await dialog.getByLabel('Name on the bill').fill('Bus, April')
    await dialog.getByRole('button', { name: 'Issue bills' }).click()
    await closed()
    await page.getByText('1 bill issued').waitFor()
    await open('Fee billing')
    await page.getByText('Bus, April').first().waitFor()
  })

  useCase('SVC-06', 'Put the school and the stops on a map', async ({ openTab, call }) => {
    const { token } = (await call('demo', null, { school: 'maple' })).data
    const made = await call('crm', token, {
      action: 'staff',
      login: 'northdriver',
      name: 'Imran Shaikh',
      active: true,
      password,
      role: 'Driver',
      additional: [],
    })
    assert.ok(made.status < 400, JSON.stringify(made.data))
    const tab = await erp(openTab, 'Transport')
    const { page, dialog, press, choose, closed, alert, row } = tab
    const map = dialog.locator('iframe')
    const ready = () => dialog.frameLocator('iframe').locator('canvas').waitFor()
    await press('School location')
    await ready()
    const place = dialog.getByLabel('Map location')
    assert.equal(await place.inputValue(), '')
    await map.click({ position: { x: 200, y: 120 } })
    await page.waitForFunction(() =>
      /^-?[\d.]+, -?[\d.]+$/.test(document.querySelector('[role=dialog] [name=place]').value),
    )
    await place.fill('Jubilee Hills')
    await press('Save location')
    await alert('two numbers')
    await place.fill('17.4319, 78.4073')
    await press('Save location')
    await closed()
    await page.getByText('School location saved').waitFor()

    await press('Routes')
    await row('North route').getByRole('button', { name: 'Edit' }).click()
    await ready()
    const stop = (n) => dialog.getByRole('group', { name: 'Stop ' + n })
    await stop(1).getByLabel('Map location').fill('17.4401, 78.3489')
    // A click on the map places the stop that is being edited.
    await stop(2).getByLabel('Pickup', { exact: true }).focus()
    await map.click({ position: { x: 300, y: 150 } })
    await dialog.frameLocator('iframe').getByText('Old Market').waitFor()
    const chosen = await stop(2).getByLabel('Map location').inputValue()
    assert.match(chosen, /^17\.\d+, 78\.\d+$/)
    await choose(dialog, 'Driver’s sign-in', 'Imran Shaikh (northdriver)')
    await press('Save route')
    await closed()
    // Everything is still there the next time.
    await row('North route').getByRole('button', { name: 'Edit' }).click()
    assert.equal(await stop(1).getByLabel('Map location').inputValue(), '17.4401, 78.3489')
    assert.equal(await stop(2).getByLabel('Map location').inputValue(), chosen)
    await dialog.getByRole('combobox', { name: 'Driver’s sign-in' }).getByText('Imran').waitFor()
  })

  useCase('SVC-03', 'Give a student a hostel bed and end the place', async ({ openTab }) => {
    const tab = await erp(openTab, 'Hostel')
    const { dialog, press, button, closed, row } = tab
    await press('New room')
    await dialog.getByLabel('Room').fill('101')
    await dialog.getByLabel('Building').fill('Block A')
    await dialog.getByLabel('Beds').fill('2')
    await press('Save room')
    await closed()
    await press('Add student')
    const boarder = await firstStudent(tab)
    await dialog.getByRole('button', { name: 'Add student' }).click()
    await closed()
    await row(boarder).getByText('Block A, 101').waitFor()
    await button('End place for ' + boarder).press('Enter')
    await dialog.getByRole('button', { name: 'End place' }).click()
    await closed()
    await press('Past')
    await row(boarder).getByText('Block A, 101').waitFor()
  })

  useCase('SVC-04', 'Publish a notice to everyone', async ({ openTab }) => {
    const { page, dialog, press, closed, row } = await erp(openTab, 'Notices')
    await press('New notice')
    await dialog.getByLabel('Title').fill('Sports day')
    await dialog.getByLabel('Message').fill('Wear house colours.\nGates open at 8.')
    await press('Save notice')
    await closed()
    await row('Sports day').getByText('Everyone').waitFor()
    // The ERP home shows current notices.
    await page.locator('aside nav').getByRole('button', { name: 'Overview', exact: true }).click()
    await page.getByText('Gates open at 8.').waitFor()
  })

  useCase('SVC-05', 'Pin school news to the My apps home page', async ({ openTab }) => {
    const { page, dialog, press, closed, row, choose, heading } = await erp(openTab, 'Notices')
    await press('New notice')
    await dialog.getByLabel('Title').fill('Annual day')
    await dialog.getByLabel('Message').fill('Families are welcome in the main hall from 10 am.')
    await choose(dialog, 'Type', 'Event')
    await dialog.getByRole('checkbox', { name: 'Pin to the top of My apps as a banner' }).click()
    await press('Save notice')
    await closed()
    await row('Annual day').getByText('Pinned').waitFor()
    // My apps shows the app cards and school news, with no sidebar.
    await press('Home')
    await page.getByRole('button', { name: 'Open ERP', exact: true }).waitFor()
    assert.equal(await page.locator('aside').count(), 0)
    const news = page.getByRole('region', { name: 'School news' })
    await news.locator('.news-banner').filter({ hasText: 'Annual day' }).waitFor()
    await news.locator('.news-card').filter({ hasText: 'Sports day' }).waitFor()
    await press('Manage notices')
    await heading('Notices')
  })
}
