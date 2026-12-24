import type { BusRoad, MapPlace, TripDirection } from '@campus/contracts'
import { scoped, sql, type DB } from '@campus/database'
import { decodeLine, encodeLine, findRoads, Refused, type RoadLeg } from '@campus/integrations'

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
        tx.execute(sql`UPDATE campus.bus_roads SET legs=${legs}::jsonb WHERE ${row}`),
      )
    } catch (err) {
      // No road leads there. Asking again would not help until the office moves a stop.
      if (err instanceof Refused)
        await scoped(db, scope, (tx) =>
          tx.execute(sql`UPDATE campus.bus_roads SET due='infinity' WHERE ${row}`),
        )
      else console.error('The way of a bus route was not found. It is asked again later.')
    }
    return true
  }
  return false
}

export type Road = { points: MapPlace[]; legs: RoadLeg[] }
type Stop = { place: MapPlace | null }
type Trip = { direction: TripDirection; stops: Stop[]; passed: number }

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
): { view: BusRoad; steps: (number | null)[] } | null {
  const first = direction === 'Drop' && school ? [school] : []
  const places = [...first, ...stops.flatMap((x) => x.place ?? [])]
  const same = (a: MapPlace, b?: MapPlace) => a.lat === b?.lat && a.lng === b?.lng
  if (
    !road ||
    road.points.length !== places.length ||
    road.legs.length !== places.length - 1 ||
    !places.every((x, i) => same(x, road.points[i]))
  )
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
  const on = !parts || parts.away <= beside
  // Away from the road, the way back to it is a guess.
  if (next >= 0)
    steps[next] = parts ? lengthOf(parts.front) + (on ? 0 : parts.away * roadFactor) : null
  return {
    view: {
      done: encodeLine([...behind, ...(parts?.behind ?? [])]),
      ahead: encodeLine([...(parts?.front ?? []), ...front]),
      on: next < 0 || (!!parts && on),
    },
    steps,
  }
}
