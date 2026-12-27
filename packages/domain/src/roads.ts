import type { BusRoad, MapPlace, TripDirection } from '@campus/contracts'
import { scoped, sql, type DB } from '@campus/database'
import {
  decodeLine,
  encodeLine,
  findRoads,
  Refused,
  simplify,
  type RoadLeg,
} from '@campus/integrations'
import { log } from '@campus/monitoring'

// The community server of OpenStreetMap: free, no key, one request a second at most and no guarantee.
// A school server can name its own OSRM server, or "none" for straight lines.
const roadServer = () =>
  process.env.TC_ROUTE_SERVER || 'https://routing.openstreetmap.de/routed-car'

// Finds at most one way, so a worker that calls this once a second stays within the server's limit.
export async function drawRoads(db: DB) {
  const server = roadServer()
  if (server === 'none') return false
  const { rows } = await db.execute(sql`SELECT id FROM campus.schools ORDER BY id`)
  for (const { id } of rows) {
    const scope = { school: String(id), user: 'worker' }
    // The next try is set before the request, first after a minute and later after hours.
    const [want] = (
      await scoped(db, scope, (tx) =>
        tx.execute(sql`UPDATE campus.bus_roads r SET tries=least(r.tries+1,10),
          due=now()+least(interval '6 hours',interval '1 minute'*power(2,r.tries))
          FROM (SELECT route_id,direction FROM campus.bus_roads WHERE legs IS NULL AND due<=now()
            ORDER BY due LIMIT 1 FOR UPDATE SKIP LOCKED) w
          WHERE (r.route_id,r.direction)=(w.route_id,w.direction)
          RETURNING r.route_id,r.direction,r.points`),
      )
    ).rows
    if (!want) continue
    const row = sql`route_id=${want.route_id} AND direction=${want.direction}
      AND points=${JSON.stringify(want.points)}::jsonb`
    try {
      const legs = JSON.stringify(await findRoads(server, want.points as MapPlace[]))
      await scoped(db, scope, (tx) =>
        tx.execute(
          sql`UPDATE campus.bus_roads SET legs=${legs}::jsonb WHERE ${row} AND legs IS NULL`,
        ),
      )
    } catch (err) {
      // No road leads there. Asking again would not help until the office moves a stop.
      if (err instanceof Refused)
        await scoped(db, scope, (tx) =>
          tx.execute(sql`UPDATE campus.bus_roads SET due='infinity' WHERE ${row}`),
        )
      else log.warn('The way of a bus route was not found', { err })
    }
    return true
  }
  return false
}

// Once a trip is over, the way it took becomes the way of its route, and its path is deleted. The
// routing server's way stays only between stops the bus did not drive between.
export async function learnRoads(db: DB) {
  const { rows } = await db.execute(sql`SELECT id FROM campus.schools ORDER BY id`)
  let learned = false
  for (const { id } of rows)
    learned =
      (await scoped(db, { school: String(id), user: 'worker' }, async (tx) => {
        const [trip] = (
          await tx.execute(sql`UPDATE campus.bus_trips SET learned=true WHERE id=(
            SELECT id FROM campus.bus_trips WHERE NOT learned
              AND (ended IS NOT NULL OR started<=now()-interval '4 hours')
            ORDER BY started LIMIT 1 FOR UPDATE SKIP LOCKED)
            RETURNING id,route_id,direction,stops`)
        ).rows
        if (!trip) return false
        const path = (
          await tx.execute(sql`DELETE FROM campus.bus_tracks WHERE trip_id=${trip.id}
            RETURNING lat,lng,extract(epoch FROM seen)::float8 AS at`)
        ).rows as unknown as Seen[]
        const key = sql`route_id=${trip.route_id} AND direction=${trip.direction}`
        const [road] = (
          await tx.execute(sql`SELECT points,legs FROM campus.bus_roads WHERE ${key} FOR UPDATE`)
        ).rows as unknown as { points: MapPlace[]; legs: RoadLeg[] | null }[]
        // The office may have moved a stop since the trip started.
        const stops = (trip.stops as Stop[]).flatMap((x) => x.place ?? [])
        const first = trip.direction === 'Drop' ? road?.points.slice(0, -stops.length) : []
        if (!road || !samePlaces([...(first ?? []), ...stops], road.points)) return true
        path.sort((a, b) => a.at - b.at)
        const driven = drivenLegs(road.points, path)
        const legs = driven.map((x, i) => x ?? road.legs?.[i])
        if (driven.some(Boolean) && legs.every(Boolean))
          await tx.execute(
            sql`UPDATE campus.bus_roads SET legs=${JSON.stringify(legs)}::jsonb WHERE ${key}`,
          )
        return true
      })) || learned
  return learned
}

export type Road = { points: MapPlace[]; legs: RoadLeg[] }
type Stop = { place: MapPlace | null }
// A place on the path of a trip, with its time in seconds.
export type Seen = MapPlace & { at: number }
type Trip = { direction: TripDirection; stops: Stop[]; passed: number }

const samePlaces = (a: MapPlace[], b: MapPlace[]) =>
  a.length === b.length && a.every((x, i) => x.lat === b[i].lat && x.lng === b[i].lng)

const radians = (degrees: number) => (degrees * Math.PI) / 180
export function kilometres(a: MapPlace, b: MapPlace) {
  const [lat, lng] = [radians(b.lat - a.lat) / 2, radians(b.lng - a.lng) / 2]
  const h =
    Math.sin(lat) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(lng) ** 2
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)))
}
const lengthOf = (line: MapPlace[]) =>
  line.reduce((sum, x, i) => (i ? sum + kilometres(line[i - 1], x) : 0), 0)
// Roads bend, so a straight line is made this much longer.
export const roadFactor = 1.3
// Farther from the road than this, the bus has taken another one. In kilometres.
const beside = 0.1
// A stop counts as reached when the bus is this near.
export const near = 0.12
// No bus is faster, in kilometres an hour. A place that says so is a mistake of the phone.
const fastest = 120
// With a longer hole in the path, nobody knows which road the bus took.
const hole = 0.5

// The path without standing still and without wild places.
function drivenPath(seen: Seen[]) {
  const path: Seen[] = []
  for (const x of seen) {
    const last = path.at(-1)
    const km = last ? kilometres(last, x) : Infinity
    if (last && km < 0.015) continue
    if (last && km > (Math.max(1, x.at - last.at) / 3600) * fastest) {
      // A phone often begins with an old place, so the second one wins over the first.
      if (path.length === 1) path[0] = x
      continue
    }
    path.push(x)
  }
  return path
}

// The way the bus took between each two places. Null where it missed one of them or the path has a hole.
export function drivenLegs(places: MapPlace[], seen: Seen[]): (RoadLeg | null)[] {
  const path = drivenPath(seen)
  let from = 0
  // Where the path comes nearest to each place, the first time it is there.
  const stops = places.map((place) => {
    const away = (i: number) => kilometres(path[i], place)
    let best = path.findIndex((_, i) => i >= from && away(i) <= near)
    if (best < 0) return null
    for (let i = best; i < path.length && away(i) <= near; i++) if (away(i) < away(best)) best = i
    from = best
    return best
  })
  return stops.slice(1).map((end, i) => {
    const start = stops[i]
    if (start === null || end === null || end <= start) return null
    const way = path.slice(start, end + 1)
    if (way.some((x, n) => n && kilometres(way[n - 1], x) > hole)) return null
    const line = simplify(way, 8)
    return { km: lengthOf(line), line: encodeLine(line) }
  })
}

// Cuts a line at the point next to the bus.
function cut(line: MapPlace[], at: MapPlace) {
  const wide = Math.cos(radians(at.lat))
  let best = { away: Infinity, i: 0, point: line[0] }
  for (let i = 0; i < line.length - 1; i++) {
    const [a, b] = [line[i], line[i + 1]]
    const [bx, by] = [(b.lng - a.lng) * wide, b.lat - a.lat]
    const [px, py] = [(at.lng - a.lng) * wide, at.lat - a.lat]
    const length = bx * bx + by * by
    const part = length ? Math.max(0, Math.min(1, (px * bx + py * by) / length)) : 0
    const point = { lat: a.lat + (b.lat - a.lat) * part, lng: a.lng + (b.lng - a.lng) * part }
    const away = kilometres(at, point)
    if (away < best.away) best = { away, i, point }
  }
  return {
    away: best.away,
    behind: [...line.slice(0, best.i + 1), best.point],
    front: [best.point, ...line.slice(best.i + 1)],
  }
}

// The road of a trip in two parts, and the kilometres on it up to each stop from the place before.
// Null when the stops changed since the road was found, or when there is none.
export function tripRoad(
  { direction, stops, passed }: Trip,
  school: MapPlace | null,
  road: Road | null | undefined,
  at: MapPlace | null,
  seen: Seen[] = [],
): { view: BusRoad; steps: (number | null)[] } | null {
  const first = direction === 'Drop' && school ? [school] : []
  const places = [...first, ...stops.flatMap((x) => x.place ?? [])]
  if (!road || road.legs.length !== places.length - 1 || !samePlaces(places, road.points))
    return null
  // Where each stop is in `places`. The leg with one number less leads to it.
  let n = first.length
  const index = stops.map((x) => (x.place ? n++ : -1))
  const next = index.findIndex((x, i) => i >= passed && x >= 0)
  const now = next < 0 ? places.length - 1 : index[next] - 1
  const steps = index.map((x): number | null => (x > 0 ? road.legs[x - 1].km : null))
  const lines = road.legs.map((x) => decodeLine(x.line))
  const behind = lines.slice(0, Math.max(0, now)).flat()
  const front = lines.slice(now + 1).flat()
  const here = now >= 0 && next >= 0 ? lines[now] : undefined
  if (!at)
    return {
      view: { done: encodeLine(behind), ahead: encodeLine([...(here ?? []), ...front]), on: true },
      steps,
    }
  const parts = here && cut(here, at)
  // On another road, the way to the next stop is a guess, straight to it.
  const on = next < 0 || (!!parts && parts.away <= beside)
  if (next >= 0) steps[next] = parts && on ? lengthOf(parts.front) : null
  const path = drivenPath(seen)
  return {
    view: {
      // Where the bus really went, as far as its phone told.
      done: encodeLine(
        path.length ? [...simplify(path, 8), at] : [...behind, ...((on && parts?.behind) || [])],
      ),
      ahead: encodeLine([...((on && parts?.front) || []), ...front]),
      on,
    },
    steps,
  }
}
