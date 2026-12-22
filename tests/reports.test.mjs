import test from 'node:test'
import assert from 'node:assert/strict'
import {
  compact,
  gridStep,
  percent,
  periods,
  reportQuery,
} from '../apps/crm/src/features/crm/reportFormat.ts'

test('Report amounts read the way a school says them', () => {
  assert.equal(compact(0), '₹0')
  assert.equal(compact(4500000), '₹45,000')
  assert.equal(compact(68000000), '₹6.8 lakh')
  assert.equal(compact(999_900_000), '₹1 crore')
  assert.equal(percent(1, 0), 0)
})

test('The forecast chart has one to four round grid lines', () => {
  for (const peak of [1, 900, 4500000, 246500000, 999999999]) {
    const lines = Math.floor(peak / gridStep(peak))
    assert.ok(lines >= 1 && lines <= 4, peak + ' gives ' + lines)
  }
})

test('Report filters become a query the API accepts', () => {
  assert.equal(reportQuery('all', 'All owners'), 'period=all')
  assert.equal(reportQuery('year:2027 & 28', 'maya'), 'period=year%3A2027+%26+28&owner=maya')
  assert.equal(periods(['2027-28']).at(-1).label, 'Joining 2027-28')
})
