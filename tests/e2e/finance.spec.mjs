import assert from 'node:assert/strict'
import { schools } from './data.mjs'

async function erp(openTab, section) {
  const tab = await openTab()
  await tab.app('ERP')
  await tab.open(section)
  return tab
}
async function openBill(tab) {
  await tab.page.getByLabel('Search', { exact: true }).fill('Term 1')
  await tab.page.getByText('Showing 1–1 of 1').waitFor()
  await tab
    .row('Term 1')
    .getByRole('button', { name: /^Open bill/ })
    .click()
}

export default function financeUseCases(useCase) {
  useCase('FIN-01', 'Set up a fee plan for a class', async ({ openTab }) => {
    const { page, dialog, press, button, choose, closed, alert } = await erp(openTab, 'Fee billing')
    await page.getByText('No fee plans yet.').waitFor()
    await button('New fee plan').press('Enter')
    await dialog.getByLabel('Plan name').fill('Day scholar')
    await dialog.getByLabel('Academic year').fill('2026')
    await choose(dialog, 'Class', 'Class 5')
    const first = dialog.getByRole('group', { name: 'Fee 1' })
    await first.getByLabel('Fee', { exact: true }).fill('Tuition')
    await first.getByLabel('Amount').fill('twelve')
    await press('Create fee plan')
    await alert('Enter an amount in rupees')
    await first.getByLabel('Amount').fill('12000')
    await press('Add fee')
    const second = dialog.getByRole('group', { name: 'Fee 2' })
    await second.getByLabel('Fee', { exact: true }).fill('Bus')
    await choose(second, 'Income account', 'Transport fees')
    await second.getByLabel('Amount').fill('3000.50')
    await dialog.getByText('₹15,000.50').waitFor()
    await press('Create fee plan')
    await closed()
    await button('Issue bills for Day scholar').waitFor()
  })

  useCase('FIN-02', 'Issue term bills to every student in the plan', async ({ openTab }) => {
    const { page, dialog, button, closed, alert } = await erp(openTab, 'Fee billing')
    await button('Issue bills for Day scholar').click()
    await dialog.getByText(/the 1 student in/).waitFor()
    await dialog.getByLabel('Term or month').fill('Term 1')
    await dialog.getByRole('button', { name: 'Issue bills' }).click()
    await closed()
    await page.getByText('1 bill issued').waitFor()
    // The same term cannot be billed twice, whatever the letter case.
    await button('Issue bills for Day scholar').click()
    await dialog.getByLabel('Term or month').fill('term 1')
    await dialog.getByRole('button', { name: 'Issue bills' }).click()
    await alert('already has')
    await page.keyboard.press('Escape')
    await closed()
  })

  useCase('FIN-03', 'Take a part payment and print the receipt', async ({ openTab }) => {
    const tab = await erp(openTab, 'Fee billing')
    const { dialog, press, choose, alert, printed } = tab
    await openBill(tab)
    await press('Record payment')
    await dialog.getByLabel('Amount').fill('20000')
    await press('Save payment')
    await alert('more than the balance')
    await dialog.getByLabel('Amount').fill('5000')
    await choose(dialog, 'Method', 'UPI')
    await dialog.getByLabel('Reference').fill('DEMO-1')
    await press('Save payment')
    await dialog.getByText('Part paid').waitFor()
    await dialog.getByText('₹10,000.50').waitFor()
    await printed(() => dialog.getByRole('button', { name: /^Print receipt/ }).click(), '₹5,000')
  })

  useCase('FIN-04', 'Give a concession on a bill', async ({ openTab }) => {
    const tab = await erp(openTab, 'Fee billing')
    const { dialog, press } = tab
    await openBill(tab)
    await press('Give concession')
    await dialog.getByLabel('Amount').fill('0.50')
    await dialog.getByLabel('Reason').fill('Rounding')
    await press('Save concession')
    await dialog.getByText('Concession · ₹0.50').waitFor()
  })

  useCase('FIN-05', 'Reverse a payment entered by mistake', async ({ openTab }) => {
    const tab = await erp(openTab, 'Fee billing')
    const { page, dialog, press, closed, row } = tab
    await openBill(tab)
    await dialog.getByRole('button', { name: /^Reverse RC/ }).click()
    await dialog.getByLabel('Reason').fill('Entered twice')
    await press('Reverse payment')
    await dialog.getByText('Reversed', { exact: true }).waitFor()
    await page.keyboard.press('Escape')
    await closed()
    await row('Term 1').getByText('₹15,000', { exact: true }).waitFor()
  })

  useCase('FIN-06', 'Post and reverse a balanced journal entry', async ({ openTab }) => {
    const { dialog, press, choose, closed, alert, row } = await erp(openTab, 'Accounting')
    await press('New journal entry')
    await dialog.getByLabel('Description').fill('Electricity bill')
    const debit = dialog.getByRole('group', { name: 'Line 1' })
    const credit = dialog.getByRole('group', { name: 'Line 2' })
    await choose(debit, 'Account', '5020 Rent and utilities')
    await debit.getByLabel('Debit').fill('1500')
    await choose(credit, 'Account', '1010 Bank account')
    await credit.getByLabel('Credit').fill('1400')
    await press('Post entry')
    await alert('must match')
    await credit.getByLabel('Credit').fill('1500')
    await dialog.getByText('Balanced', { exact: true }).waitFor()
    await press('Post entry')
    await closed()
    await row('Electricity bill').getByRole('button', { name: 'Reverse' }).click()
    await dialog.getByLabel('Reason').fill('Wrong month')
    await press('Reverse entry')
    await closed()
    await row('Wrong month').waitFor()
  })

  useCase(
    'FIN-07',
    'Read the trial balance, income statement and balance sheet',
    async ({ openTab }) => {
      const { page, press, row } = await erp(openTab, 'Accounting')
      await press('Trial balance')
      await row('1200 Fees receivable').waitFor()
      await press('Income and expenditure')
      await page.getByText('Surplus').waitFor()
      await press('Balance sheet')
      await page.getByText('Total assets').waitFor()
      const totals = await page.evaluate(() => {
        const value = (label) =>
          [...document.querySelectorAll('strong')].find((el) => el.textContent === label)
            .nextElementSibling.textContent
        return [value('Total assets'), value('Liabilities and funds')]
      })
      assert.equal(totals[0], totals[1])
    },
  )

  useCase('FIN-08', 'Add an account to the chart of accounts', async ({ openTab }) => {
    const { dialog, press, closed, row, school, app, open } = await erp(openTab, 'Accounting')
    await press('Accounts')
    await press('New account')
    await dialog.getByLabel('Account name').fill('Sports')
    await dialog.getByLabel('Code').fill('5100')
    await press('Save account')
    await closed()
    await row('5100 Sports').waitFor()
    // Another school keeps its own chart.
    await school(schools.cedar)
    await app('ERP')
    await open('Accounting')
    await press('Accounts')
    await row('5990 Other expenses').waitFor()
    assert.equal(await row('5100 Sports').count(), 0)
  })

  useCase('FIN-09', 'Collect one payment across a student’s open bills', async ({ openTab }) => {
    const { page, dialog, press, closed, row } = await erp(openTab, 'Fee billing')
    await press('Collect payment')
    await dialog.getByLabel('Find a student').fill('Fernandes')
    await dialog.getByRole('checkbox', { name: /Term 1/ }).check()
    await dialog.getByLabel(/^Amount for FB/).fill('1000')
    await press('Record ₹1,000 received')
    await closed()
    await page.getByText('Payment recorded against 1 bill').waitFor()
    await row('Term 1').getByText('₹14,000', { exact: true }).waitFor()
  })

  useCase('FIN-10', 'Apply late fees and check the day’s collection', async ({ openTab }) => {
    const { page, press, closed, row, fits } = await erp(openTab, 'Fee billing')
    await press('Apply late fees')
    await press('Bill late fees')
    await closed()
    await page.getByText('No bills are due a late fee').waitFor()
    await press('Collections')
    await page.getByRole('heading', { name: 'Daily collection' }).waitFor()
    await row('Fernandes').first().waitFor()
    await page.getByText('No online payments yet.').waitFor()
    await page.setViewportSize({ width: 390, height: 844 })
    await fits('Collections')
  })

  // The dues are cancelled at the end, so later use cases find the family as it was.
  const cancelDues = async ({ page, dialog, press, closed, row }, label) => {
    await page.getByLabel('Search', { exact: true }).fill(label)
    await page.getByText('Showing 1–1 of 1').waitFor()
    await row(label)
      .getByRole('button', { name: /^Open bill/ })
      .click()
    await press('Cancel bill')
    await dialog.getByLabel('Reason').fill('Entered as an example')
    await press('Cancel this bill')
    await dialog.getByText('Cancelled', { exact: true }).waitFor()
    await page.keyboard.press('Escape')
    await closed()
  }

  useCase('FIN-11', 'Add what a family owed before the school joined', async ({ openTab }) => {
    const tab = await erp(openTab, 'Fee billing')
    const { page, dialog, button, press, choose, closed, alert, row, phone } = tab
    await button('Add previous dues').press('Enter')
    await dialog.getByLabel('Find a student').fill('Fernandes')
    await dialog.getByRole('combobox', { name: 'Student', exact: true }).click()
    await page.getByRole('option', { name: /Tejas A Fernandes/ }).click()
    await dialog.getByLabel('What for').fill('Term 3 of last year')
    await dialog.getByLabel('Amount owed').fill('some')
    await dialog.getByLabel('Was due on', { exact: true }).fill('10/01/2026')
    await dialog.locator('footer').getByRole('button', { name: 'Add previous dues' }).click()
    await alert('Enter an amount in rupees')
    await dialog.getByLabel('Amount owed').fill('4500')
    await phone('Add previous dues')
    await dialog.locator('footer').getByRole('button', { name: 'Add previous dues' }).click()
    await closed()
    await page.getByText('Previous dues added', { exact: true }).waitFor()
    await row('Term 3 of last year').getByText('₹4,500', { exact: true }).first().waitFor()
    await row('Term 3 of last year').getByText('Overdue', { exact: true }).waitFor()
    await phone('Fee billing with previous dues')
    await cancelDues(tab, 'Term 3 of last year')
  })

  useCase('FIN-12', 'Import previous dues from a spreadsheet', async ({ openTab }) => {
    const tab = await erp(openTab, 'Fee billing')
    const { page, dialog, press, closed, phone } = tab
    const number = (
      await page.locator('tr').filter({ hasText: 'Fernandes' }).first().innerText()
    ).match(/TC-\d+/)[0]
    const file = (rows) => ({
      name: 'dues.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('admissionNo,student,amount,dueDate,for\n' + rows),
    })
    await press('Import previous dues')
    const input = dialog.getByLabel('CSV file')
    await input.setInputFiles(file(number + ',Somebody Else,2500,,\nTC-9999,,100,,\n'))
    await dialog.getByText('is Tejas A Fernandes, not Somebody Else', { exact: false }).waitFor()
    await dialog.getByText('no student has admission number TC-9999').waitFor()
    await phone('Import previous dues')
    await input.setInputFiles(file(number + ',Tejas A Fernandes,"2,500",10/01/2026,Old bus fee\n'))
    await dialog.getByText('1 of 1 rows ready').waitFor()
    // A date after today is refused, and the file is checked again with the corrected one.
    await dialog.getByLabel('Balance as on', { exact: true }).fill('01/04/2199')
    await dialog.getByRole('alert').filter({ hasText: 'on or before today' }).waitFor()
    const now = new Date()
    const year = now.getFullYear() - (now.getMonth() < 3 ? 1 : 0)
    await dialog.getByLabel('Balance as on', { exact: true }).fill('01/04/' + year)
    await dialog.getByText('1 of 1 rows ready').waitFor()
    await press('Import 1 row')
    await closed()
    await page.getByText('Previous dues added for 1 row').waitFor()
    await cancelDues(tab, 'Old bus fee')
  })
}
