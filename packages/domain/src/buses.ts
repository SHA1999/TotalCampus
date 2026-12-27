import {
  busPositionCommand,
  busProgressCommand,
  id as validId,
  schoolPlaceCommand,
  startTripCommand,
  type Bus,
  type Buses,
  type BusStop,
  type FamilyBus,
  type FamilyBuses,
  type MapPlace,
  type NextTrip,
  type ServiceStop,
  type TransportSetup,
  type TripDirection,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { denied, invalid, member, missing, Problem, requireAccess } from './base'
import { listBranches } from './branches'
import { conflict } from './conflict'
import { familyChildren } from './portal'
import { kilometres, near, roadFactor, tripRoad, type Road } from './roads'

// The free OpenFreeMap style. A school server can name another one, such as its own copy.
const mapStyle = () => process.env.TC_MAP_STYLE || 'https://tiles.openfreemap.org/styles/positron'

// The estimate is plain on purpose: the way along the roads at one average speed. Where the road is
// not known, it takes straight lines and makes them longer, because roads bend. It knows nothing about traffic.
export const averageSpeed = 20
// Farther than this from every place of its route, the bus is not on its way yet. In kilometres.
const away = 50
// How long after the last planned stop a trip that never started is still expected, in minutes.
const patience = 60
// Families hear that the bus is near when it is this many minutes from their stop.
const nearMinutes = 10

type TripStop = { name: string; time: string | null; place: MapPlace | null; school: boolean }
// What campus.bus_state returns.
export type BusState = {
  today: string
  time: string
  route: Bus['route']
  stops: ServiceStop[]
  school: MapPlace | null
  days: number[]
  holidays: string[]
  done: TripDirection[]
  trip: {
    id: string
    direction: TripDirection
    started: string
    stops: TripStop[]
    passed: number
    lat: number | null
    lng: number | null
    heading: number | null
    age: number | null
  } | null
  // The way of the trip along the roads, once the worker has found it.
  road?: Road | null
  // Where the bus has been on this trip: latitude, longitude and seconds.
  track?: [number, number, number][] | null
  stop?: string
  riders?: Record<string, number>
}

// The stops in the order of a trip. The morning trip ends at the school.
export function tripStops(stops: ServiceStop[], direction: TripDirection, school: MapPlace | null) {
  const key = direction === 'Pickup' ? 'pickup' : 'drop'
  const list: TripStop[] = [...stops]
    .sort((a, b) => a[key].localeCompare(b[key]))
    .map((x) => ({ name: x.name, time: x[key], place: x.place ?? null, school: false }))
  if (direction === 'Pickup') list.push({ name: 'School', time: null, place: school, school: true })
  return list
}

// Distance and time from the bus to each stop ahead, along the stops in between. `steps` holds the
// kilometres of road up to each stop from the place before it, where they are known.
export function ahead(
  from: MapPlace | null,
  stops: TripStop[],
  passed: number,
  steps: (number | null)[] = [],
) {
  let at = from
  let sum = 0
  return stops.map((stop, i) => {
    if (i < passed || !at || !stop.place) return { km: null, minutes: null }
    sum += steps[i] ?? kilometres(at, stop.place) * roadFactor
    at = stop.place
    return {
      km: Math.round(sum * 10) / 10,
      minutes: Math.max(1, Math.ceil((sum / averageSpeed) * 60)),
    }
  })
}

// The bus may miss a stop, so the two after the next one count as well. A bus that has not been
// anywhere yet cannot be at the end of its trip: the morning bus often sets off from the school.
export function reached(at: MapPlace, stops: TripStop[], passed: number) {
  for (let i = passed; i < Math.min(stops.length, passed + 3); i++) {
    const { place } = stops[i]
    if (!passed && i && i === stops.length - 1) break
    if (place && kilometres(at, place) <= near) return i + 1
  }
  return passed
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
const dayAfter = (day: string, days: number) =>
  new Date(Date.parse(day + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10)

export function nextTrip(state: BusState): NextTrip | null {
  const { stops, stop, today, time } = state
  if (!stops.length) return null
  const own = stops.find((x) => x.name === stop)
  for (let i = 0; i <= 60; i++) {
    const day = dayAfter(today, i)
    const weekday = new Date(day + 'T00:00:00Z').getUTCDay() || 7
    if (!state.days.includes(weekday) || state.holidays.includes(day)) continue
    for (const direction of ['Pickup', 'Drop'] as const) {
      const key = direction === 'Pickup' ? 'pickup' : 'drop'
      const times = stops.map((x) => x[key]).sort()
      if (
        !i &&
        (state.done.includes(direction) ||
          minutesOf(time) > minutesOf(times[times.length - 1]) + patience)
      )
        continue
      const starts = times[0]
      return { day, direction, starts, stopTime: own?.[key] ?? null, late: !i && time > starts }
    }
  }
  return null
}

// How far the next stop is, when the bus is far from all of them.
export function farOff(at: MapPlace, stops: TripStop[], passed: number) {
  const next = stops.slice(passed).find((x) => x.place)?.place
  if (!next || stops.some((x) => x.place && kilometres(at, x.place) <= away)) return null
  return Math.round(kilometres(at, next))
}

export function busView(state: BusState): Bus {
  const { trip, riders } = state
  const count = (name: string) => (riders ? (riders[name] ?? 0) : null)
  const at =
    trip && trip.lat !== null && trip.lng !== null ? { lat: trip.lat, lng: trip.lng } : null
  const far = trip && at && farOff(at, trip.stops, trip.passed)
  // From far away neither a time nor a line to the bus would mean anything.
  const from = far ? null : at
  const seen = state.track?.map(([lat, lng, at]) => ({ lat, lng, at }))
  const road = trip && tripRoad(trip, state.school, state.road, from, seen)
  const distances = trip ? ahead(from, trip.stops, trip.passed, road?.steps) : []
  return {
    today: state.today,
    route: state.route,
    school: state.school,
    stop: state.stop ?? null,
    trip: trip && {
      id: trip.id,
      direction: trip.direction,
      started: new Date(trip.started).toISOString(),
      passed: trip.passed,
      stops: trip.stops.map((x, i): BusStop => ({
        ...x,
        ...distances[i],
        riders: x.school ? null : count(x.name),
      })),
      road: road?.view ?? null,
      far,
      position: at && { ...at, heading: trip.heading, age: Math.max(0, trip.age ?? 0) },
    },
    next: trip ? null : nextTrip(state),
    stops: state.stops.map(({ name, pickup, drop }) => ({
      name,
      pickup,
      drop,
      riders: count(name),
    })),
  }
}

export async function familyBus(tx: Tx, key: string): Promise<FamilyBus> {
  await requireAccess(tx, 'family')
  const id = validId.parse(key).toLowerCase()
  const [row] = (await tx.execute(sql`SELECT campus.family_bus(${id}) AS state`)).rows
  // No place on a bus is an answer. Someone else's child is not.
  if (!row?.state && !(await familyChildren(tx)).some((x) => x.id === id)) throw missing()
  return { map: mapStyle(), bus: row?.state ? busView(row.state as BusState) : null }
}

// Every open map asks again after a few seconds, and all families on a bus get the same answer about it.
// So each answer is kept for a moment. It is made anew as soon as the bus moves, since `stamp` changes then.
const kept = new Map<string, { stamp: string; made: number; state: BusState }>()
const keptFor = 5000
async function routeState(tx: Tx, x: { student: string; key: string; stamp: string }) {
  const now = Date.now()
  const last = kept.get(x.key)
  if (last && last.stamp === x.stamp && now - last.made < keptFor) {
    const { state } = last
    const { trip } = state
    // The place of the bus is older by now than when the answer was made.
    if (trip?.age == null) return state
    return { ...state, trip: { ...trip, age: trip.age + Math.round((now - last.made) / 1000) } }
  }
  const [row] = (await tx.execute(sql`SELECT campus.family_bus(${x.student}) AS state`)).rows
  const state = row?.state as BusState | undefined
  if (!state) return
  for (const [key, old] of kept) if (now - old.made >= keptFor) kept.delete(key)
  kept.set(x.key, { stamp: x.stamp, made: now, state })
  return state
}

export async function familyBuses(tx: Tx): Promise<FamilyBuses> {
  await requireAccess(tx, 'family')
  // The database decides each time which buses this family may see. Only the answer about a bus is shared.
  const { rows } = await tx.execute(
    sql`SELECT student,school,route,stop,stamp FROM campus.family_routes()`,
  )
  const buses: FamilyBuses['buses'] = []
  for (const row of rows) {
    const [id, stop] = [String(row.student), String(row.stop)]
    const same = buses.find((x) => x.route.id === row.route && x.stop === stop)
    if (same) {
      same.children.push(id)
      continue
    }
    const key = `${row.school}:${row.route}`
    const state = await routeState(tx, { student: id, key, stamp: String(row.stamp) })
    if (state) buses.push({ ...busView({ ...state, stop }), children: [id] })
  }
  return { map: mapStyle(), buses }
}

const views = (rows: Record<string, unknown>[]): Buses => ({
  map: mapStyle(),
  buses: rows.filter((x) => x.state).map((x) => busView(x.state as BusState)),
})
export async function buses(tx: Tx): Promise<Buses> {
  const { permissions: p } = await member(tx)
  if (!p.roster && !p.fees) throw denied()
  const { rows } = await tx.execute(sql`SELECT campus.work_bus(g.id) AS state
    FROM campus.service_groups g WHERE g.kind='Transport' AND g.active ORDER BY g.name,g.id`)
  return views(rows)
}
export async function driverBuses(tx: Tx): Promise<Buses> {
  await requireAccess(tx, 'driver')
  const { rows } = await tx.execute(
    sql`SELECT campus.work_bus(id) AS state FROM campus.driver_routes()`,
  )
  return views(rows)
}

export async function startTrip(tx: Tx, input: unknown) {
  await requireAccess(tx, 'driver')
  const c = startTripCommand.parse(input)
  // Two taps, or a tap on two phones, start one trip.
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(60,hashtext(campus.school_ctx()||${c.routeId}::text))`,
  )
  const [old] = (
    await tx.execute(
      sql`SELECT route_id,direction,driver=campus.user_ctx() AS mine FROM campus.bus_trips WHERE id=${c.id}`,
    )
  ).rows
  if (old) {
    if (!old.mine || old.route_id !== c.routeId || old.direction !== c.direction)
      throw new Problem(409, 'This request ID is already in use.')
    return { id: c.id }
  }
  const [row] = (
    await tx.execute(
      sql`SELECT campus.work_bus(${c.routeId}) AS state WHERE campus.drives(${c.routeId})`,
    )
  ).rows
  if (!row?.state) throw missing()
  const state = row.state as BusState
  // A driver has one bus. Whatever was left open ends here.
  await tx.execute(sql`UPDATE campus.bus_trips SET ended=now(),lat=NULL,lng=NULL,heading=NULL,located=NULL
    WHERE ended IS NULL AND (route_id=${c.routeId} OR driver=campus.user_ctx())`)
  const stops = JSON.stringify(tripStops(state.stops, c.direction, state.school))
  const saved =
    await tx.execute(sql`INSERT INTO campus.bus_trips(school_id,id,route_id,direction,driver,stops)
    VALUES(campus.school_ctx(),${c.id},${c.routeId},${c.direction},campus.user_ctx(),${stops}::jsonb)
    ON CONFLICT DO NOTHING`)
  if (!saved.rowCount) throw new Problem(409, 'This request ID is already in use.')
  return { id: c.id }
}

async function openTrip(tx: Tx, key: string) {
  await requireAccess(tx, 'driver')
  const id = validId.parse(key).toLowerCase()
  const [trip] = (
    await tx.execute(sql`SELECT route_id,direction,alerted,stops,passed,ended IS NOT NULL OR started<=now()-interval '4 hours' AS over
      FROM campus.bus_trips WHERE id=${id} AND driver=campus.user_ctx()`)
  ).rows
  if (!trip) throw missing()
  return {
    id,
    route: String(trip.route_id),
    direction: trip.direction as TripDirection,
    alerted: Number(trip.alerted),
    stops: trip.stops as TripStop[],
    passed: Number(trip.passed),
    over: Boolean(trip.over),
  }
}
const over = () => new Problem(409, 'This trip has ended. Start a new one.')

// Families at a stop hear once that the bus is near, and families of the morning bus that it is at the school.
const schoolAlert = (tx: Tx, trip: string) =>
  tx.execute(sql`SELECT campus.raise_bus_alert(${trip},NULL,NULL)`)
async function busAlerts(tx: Tx, trip: Awaited<ReturnType<typeof openTrip>>, passed: number) {
  const { id, stops, alerted } = trip
  const last = stops.filter((x) => !x.school).length
  if (alerted < last) {
    const [row] = (await tx.execute(sql`SELECT campus.work_bus(${trip.route}) AS state`)).rows
    const live = row?.state ? busView(row.state as BusState).trip : null
    let told = alerted
    for (let i = alerted; i < last; i++) {
      const minutes = i < passed ? 0 : (live?.stops[i].minutes ?? Infinity)
      if (minutes > nearMinutes) break
      told = i + 1
      // A stop that the driver ticked by hand may be far behind.
      if (i < trip.passed) continue
      await tx.execute(sql`SELECT campus.raise_bus_alert(${id},${stops[i].name},${minutes})`)
    }
    if (told > alerted)
      await tx.execute(sql`UPDATE campus.bus_trips SET alerted=${told} WHERE id=${id}`)
  }
  if (trip.direction === 'Pickup' && passed === stops.length && trip.passed < passed)
    await schoolAlert(tx, id)
}

export async function moveBus(tx: Tx, key: string, input: unknown) {
  const trip = await openTrip(tx, key)
  const c = busPositionCommand.parse(input)
  if (trip.over) throw over()
  const passed = reached(c, trip.stops, trip.passed)
  // The driver can correct the stop at the same moment, so this only ever adds to it.
  const saved = await tx.execute(sql`UPDATE campus.bus_trips SET lat=${c.lat},lng=${c.lng},
    heading=${c.heading},located=now(),passed=CASE WHEN passed=${trip.passed} THEN ${passed} ELSE passed END
    WHERE id=${trip.id} AND ended IS NULL`)
  if (!saved.rowCount) throw over()
  await busAlerts(tx, trip, passed)
  // The path teaches the route. A bus that stands still or is far away adds nothing to it.
  if (farOff(c, trip.stops, 0)) return { passed }
  await tx.execute(sql`INSERT INTO campus.bus_tracks(school_id,trip_id,lat,lng)
    SELECT campus.school_ctx(),${trip.id},${c.lat},${c.lng} WHERE NOT EXISTS(
      SELECT FROM (SELECT lat,lng FROM campus.bus_tracks WHERE trip_id=${trip.id} ORDER BY seen DESC LIMIT 1) p
      WHERE abs(p.lat-${c.lat})<0.0001 AND abs(p.lng-${c.lng})<0.0001) ON CONFLICT DO NOTHING`)
  return { passed }
}

export async function passStops(tx: Tx, key: string, input: unknown) {
  const trip = await openTrip(tx, key)
  const { passed } = busProgressCommand.parse(input)
  if (trip.over) throw over()
  if (passed > trip.stops.length) throw invalid('This trip has fewer stops.')
  const saved = await tx.execute(
    sql`UPDATE campus.bus_trips SET passed=${passed} WHERE id=${trip.id} AND ended IS NULL`,
  )
  if (!saved.rowCount) throw over()
  if (trip.direction === 'Pickup' && passed === trip.stops.length) await schoolAlert(tx, trip.id)
  return { passed }
}

export async function endTrip(tx: Tx, key: string) {
  const { id } = await openTrip(tx, key)
  await tx.execute(sql`UPDATE campus.bus_trips SET ended=now(),lat=NULL,lng=NULL,heading=NULL,located=NULL
    WHERE id=${id} AND ended IS NULL`)
  return { id }
}

export async function transportSetup(tx: Tx): Promise<TransportSetup> {
  await requireAccess(tx, 'manageAcademics')
  const { rows: schools } =
    await tx.execute(sql`SELECT b.id AS "branchId",b.name,b.main,CASE WHEN p.lat IS NOT NULL THEN
      jsonb_build_object('lat',p.lat,'lng',p.lng,'version',p.version) END AS place
    FROM campus.branches b LEFT JOIN campus.school_places p ON (p.school_id,p.branch_id)=(b.school_id,b.id)
    WHERE b.active ORDER BY NOT b.main,lower(b.name)`)
  const { rows: drivers } = await tx.execute(sql`SELECT login,name FROM campus.bus_drivers()`)
  return { map: mapStyle(), schools, drivers } as unknown as TransportSetup
}
export async function placeSchool(tx: Tx, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const c = schoolPlaceCommand.parse(input)
  const branches = await listBranches(tx)
  const branch = branches.find((b) => (c.branchId ? b.id === c.branchId : b.main))
  if (!branch) throw invalid('Choose a branch of this school.')
  const same = await tx.execute(sql`SELECT 1 FROM campus.school_places
    WHERE branch_id=${branch.id} AND lat=${c.lat} AND lng=${c.lng} AND version IN (${c.version},${c.version + 1})`)
  if (same.rowCount) return { saved: true }
  const saved = c.version
    ? await tx.execute(sql`UPDATE campus.school_places SET lat=${c.lat},lng=${c.lng},version=version+1
        WHERE branch_id=${branch.id} AND version=${c.version}`)
    : await tx.execute(sql`INSERT INTO campus.school_places(school_id,branch_id,lat,lng)
        VALUES(campus.school_ctx(),${branch.id},${c.lat},${c.lng}) ON CONFLICT DO NOTHING`)
  if (!saved.rowCount) throw conflict()
  return { saved: true }
}
