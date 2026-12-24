import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ahead,
  busView,
  kilometres,
  nextTrip,
  reached,
  tripStops,
} from '../packages/domain/dist/buses.js'

const at = (lat, lng = 78.4) => ({ lat, lng })
const stops = [
  { name: 'Old Market', pickup: '07:20', drop: '15:55', place: at(17.42) },
  { name: 'Lake View', pickup: '07:10', drop: '16:05', place: at(17.4) },
  { name: 'Hill Gate', pickup: '07:30', drop: '15:45', place: null },
]
// 2026-12-24 is a Thursday.
const state = {
  today: '2026-12-24',
  time: '06:30',
  route: { id: '1', name: 'North', place: '', contact: '', phone: '' },
  stops,
  school: at(17.46),
  days: [1, 2, 3, 4, 5, 6],
  holidays: [],
  done: [],
  trip: null,
  stop: 'Old Market',
}

test('A morning trip ends at the school and an afternoon trip follows the drop times', () => {
  const names = (direction) => tripStops(stops, direction, state.school).map((x) => x.name)
  assert.deepEqual(names('Pickup'), ['Lake View', 'Old Market', 'Hill Gate', 'School'])
  assert.deepEqual(names('Drop'), ['Hill Gate', 'Old Market', 'Lake View'])
})
test('Arrival is the distance along the stops at 20 km an hour', () => {
  const list = tripStops(stops, 'Pickup', state.school)
  // One hundredth of a degree north is 1.112 km.
  assert.ok(Math.abs(kilometres(at(17.39), at(17.4)) - 1.112) < 0.001)
  const [lake, market, hill, school] = ahead(at(17.39), list, 0)
  assert.deepEqual(lake, { km: 1.4, minutes: 5 })
  assert.deepEqual(market, { km: 4.3, minutes: 14 })
  // A stop without a location gets no estimate and does not break the ones after it.
  assert.deepEqual(hill, { km: null, minutes: null })
  assert.deepEqual(school, { km: 10.1, minutes: 31 })
  assert.deepEqual(ahead(at(17.41), list, 1)[0], { km: null, minutes: null })
  assert.deepEqual(ahead(null, list, 0)[0], { km: null, minutes: null })
})
test('A stop is reached within 120 m, also when the one before it was missed', () => {
  const list = tripStops(stops, 'Pickup', state.school)
  assert.equal(reached(at(17.39), list, 0), 0)
  assert.equal(reached(at(17.4009), list, 0), 1)
  assert.equal(reached(at(17.42), list, 0), 2)
  // Driving past an earlier stop again changes nothing.
  assert.equal(reached(at(17.4), list, 2), 2)
  // The morning bus sets off from the school, which is also where it ends.
  const short = tripStops(stops.slice(0, 1), 'Pickup', state.school)
  assert.equal(reached(state.school, short, 0), 0)
  assert.equal(reached(state.school, short, 1), 2)
})
test('Without a trip the next one comes from the stop times and the school calendar', () => {
  const next = (change) => {
    const { day, direction, starts, stopTime, late } = nextTrip({ ...state, ...change })
    return [day.slice(8), direction, starts, stopTime, late]
  }
  assert.deepEqual(next({}), ['24', 'Pickup', '07:10', '07:20', false])
  assert.deepEqual(next({ time: '07:25' }), ['24', 'Pickup', '07:10', '07:20', true])
  // An hour after its last stop the morning trip is no longer expected.
  assert.deepEqual(next({ time: '08:31' }), ['24', 'Drop', '15:45', '15:55', false])
  assert.deepEqual(next({ done: ['Pickup'] }), ['24', 'Drop', '15:45', '15:55', false])
  const over = { done: ['Pickup', 'Drop'] }
  assert.deepEqual(next(over), ['25', 'Pickup', '07:10', '07:20', false])
  // Friday is a holiday, Sunday is not a school day.
  assert.deepEqual(next({ ...over, holidays: ['2026-12-25', '2026-12-26'] })[0], '28')
  assert.equal(nextTrip({ ...state, stops: [] }), null)
})
test('A view hides the numbers of students unless the answer has them', () => {
  assert.equal(busView(state).stops[0].riders, null)
  assert.equal(busView({ ...state, riders: { 'Lake View': 3 } }).stops[1].riders, 3)
  assert.equal(busView({ ...state, riders: {} }).stops[1].riders, 0)
})
