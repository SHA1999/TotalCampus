import test from 'node:test'
import assert from 'node:assert/strict'
import { decodeLine, encodeLine, simplify } from '../packages/integrations/dist/roads.js'
import { drivenLegs, kilometres } from '../packages/domain/dist/roads.js'
import { ahead, busView, nextTrip, reached, tripStops } from '../packages/domain/dist/buses.js'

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

test('A line along the roads is packed small and comes back the same', () => {
  // The example of the format's own description.
  const line = [at(38.5, -120.2), at(40.7, -120.95), at(43.252, -126.453)]
  assert.equal(encodeLine(line), '_p~iF~ps|U_ulLnnqC_mqNvxq`@')
  assert.deepEqual(decodeLine(encodeLine(line)), line)
  assert.deepEqual(decodeLine(''), [])
  // A bend of one metre goes, one of a hundred metres stays.
  const bend = (lng) => [at(17.4), at(17.41, lng), at(17.42)]
  assert.equal(simplify(bend(78.40001)).length, 2)
  assert.equal(simplify(bend(78.401)).length, 3)
})
test('The bus follows the road, and its length decides the minutes', () => {
  // From Lake View to Old Market the road first goes east, then north, then back west.
  const east = 78.41
  const lines = [
    [at(17.4), at(17.4, east), at(17.42, east), at(17.42)],
    [at(17.42), at(17.46)],
  ]
  const road = {
    points: [at(17.4), at(17.42), at(17.46)],
    legs: lines.map((x) => ({ km: 5, line: encodeLine(x) })),
  }
  const view = (place, passed, change = {}) => {
    const trip = {
      id: '1',
      direction: 'Pickup',
      started: '2026-12-24T01:40:00Z',
      stops: tripStops(stops, 'Pickup', state.school),
      passed,
      lat: place?.lat ?? null,
      lng: place?.lng ?? null,
      heading: null,
      age: 1,
    }
    return busView({ ...state, road, trip, ...change }).trip
  }
  // Half way up the eastern road there are 1.1 km north and 1.1 km west to go.
  const half = view(at(17.41, east), 1)
  assert.equal(half.road.on, true)
  assert.equal(half.stops[1].km, 2.2)
  assert.equal(half.stops[3].km, 7.2)
  assert.deepEqual(decodeLine(half.road.done), [at(17.4), at(17.4, east), at(17.41, east)])
  assert.deepEqual(decodeLine(half.road.ahead)[0], at(17.41, east))
  // Before the first stop, or on another road, the way to the next stop is a guess.
  const early = view(at(17.39), 0)
  assert.deepEqual([early.road.on, early.road.done], [false, ''])
  assert.deepEqual([early.stops[0].km, early.stops[1].km], [1.4, 6.4])
  const lost = view(at(17.409, 78.39), 1)
  assert.equal(lost.road.on, false)
  // Straight to Old Market with a bit more for the bends, and along the road from there.
  assert.deepEqual([lost.stops[1].km, lost.stops[3].km], [2.1, 7.1])
  assert.deepEqual(decodeLine(lost.road.ahead), lines[1])
  // Behind the bus is where it really went, not where it should have.
  const track = [
    [17.4, 78.4, 0],
    [17.4, 78.39, 200],
  ]
  assert.deepEqual(decodeLine(view(at(17.409, 78.39), 1, { track }).road.done), [
    at(17.4),
    at(17.4, 78.39),
    at(17.409, 78.39),
  ])
  assert.equal(view(at(17.46), 4).road.ahead, '')
  assert.equal(view(null, 1).road.on, true)
  // The road of older stops is not used.
  const older = { ...road, points: [at(17.4), at(17.42), at(17.5)] }
  assert.equal(view(half.position, 1, { road: older }).road, null)
  assert.equal(view(at(17.41, east), 1, { road: null }).road, null)
})

// A bus that drives through these places at 36 km an hour and tells its place every five seconds.
const drive = (...places) => {
  const seen = [{ ...places[0], at: 0 }]
  for (const [i, to] of places.slice(1).entries()) {
    const from = places[i]
    const steps = Math.ceil(kilometres(from, to) / 0.05)
    for (let n = 1; n <= steps; n++)
      seen.push({
        lat: from.lat + ((to.lat - from.lat) * n) / steps,
        lng: from.lng + ((to.lng - from.lng) * n) / steps,
        at: seen.at(-1).at + 5,
      })
  }
  return seen
}
test('The way the driver took becomes the way of the route', () => {
  const places = [at(17.4), at(17.42), at(17.46)]
  const west = [at(17.4, 78.39), at(17.42, 78.39)]
  const seen = drive(at(17.39), at(17.4), ...west, at(17.42), at(17.46))
  const [first, second] = drivenLegs(places, seen)
  assert.deepEqual(decodeLine(first.line), [at(17.4), ...west, at(17.42)])
  assert.equal(Math.round(first.km * 10) / 10, 4.3)
  assert.deepEqual(decodeLine(second.line), [at(17.42), at(17.46)])

  // Standing still, small shakes and one wild place change nothing.
  const [a, b] = [seen.slice(0, 60), seen.slice(60).map((x) => ({ ...x, at: x.at + 600 }))]
  const still = [1, 2, 3].map((n) => ({
    ...a.at(-1),
    lat: a.at(-1).lat + 0.00005,
    at: a.at(-1).at + n,
  }))
  const wild = { ...at(17.9, 78.9), at: a.at(-1).at + 5 }
  assert.deepEqual(drivenLegs(places, [...a, ...still, wild, ...b]), [first, second])
  // Neither does an old place at the start.
  const old = { ...at(17.9, 78.9), at: -5 }
  assert.deepEqual(drivenLegs(places, [old, ...seen]), [first, second])
})
test('A part of the route that the bus did not show is not learned', () => {
  const places = [at(17.4), at(17.42), at(17.46)]
  assert.deepEqual(drivenLegs(places, []), [null, null])
  // Straight past Old Market on another road.
  const past = drive(at(17.4), at(17.4, 78.39), at(17.46, 78.39), at(17.46))
  assert.deepEqual(drivenLegs(places, past), [null, null])
  // The phone was silent for a kilometre between the last two stops.
  const silent = drive(...places).filter((x) => x.lat < 17.43 || x.lat > 17.44)
  const [first, second] = drivenLegs(places, silent)
  assert.ok(first)
  assert.equal(second, null)
})

test('Far from the whole route there is a distance and no time', () => {
  const view = (place, passed = 0) => {
    const stopsNow = tripStops(stops, 'Pickup', state.school)
    const trip = { id: '1', direction: 'Pickup', started: '2026-12-24T01:40:00Z', age: 1 }
    const now = { ...trip, stops: stopsNow, passed, lat: place.lat, lng: place.lng, heading: null }
    return busView({ ...state, trip: now }).trip
  }
  // Lake View is 267 km north of here.
  const lost = view(at(15))
  assert.equal(lost.far, 267)
  assert.ok(lost.stops.every((x) => x.km === null && x.minutes === null))
  assert.deepEqual([lost.position.lat, lost.position.lng], [15, 78.4])
  // 44 km away is a long first drive, but a drive.
  const near = view(at(17))
  assert.equal(near.far, null)
  assert.ok(near.stops[0].minutes > 100)
  // Once every stop is done, the bus may go anywhere.
  assert.equal(view(at(15), 4).far, null)
})
