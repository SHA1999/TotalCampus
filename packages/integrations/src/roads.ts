import { fetchFixed } from './http'

export type Point = { lat: number; lng: number }
export type RoadLeg = { km: number; line: string }

// Lines are encoded polylines with five decimals, about one metre. That is a fifth of the size of
// plain numbers, and phones ask for a line every few seconds.
export function encodeLine(points: Point[]) {
  let line = ''
  let before = [0, 0]
  const add = (change: number) => {
    let left = change < 0 ? ~(change << 1) : change << 1
    for (; left >= 32; left >>= 5) line += String.fromCharCode((32 | (left & 31)) + 63)
    line += String.fromCharCode(left + 63)
  }
  for (const { lat, lng } of points) {
    const now = [Math.round(lat * 1e5), Math.round(lng * 1e5)]
    add(now[0] - before[0])
    add(now[1] - before[1])
    before = now
  }
  return line
}
export function decodeLine(line: string): Point[] {
  const points: Point[] = []
  const sums = [0, 0]
  for (let i = 0, axis = 0; i < line.length; axis = 1 - axis) {
    let value = 0
    let byte = 32
    for (let shift = 0; byte >= 32; shift += 5) {
      byte = line.charCodeAt(i++) - 63
      value |= (byte & 31) << shift
    }
    sums[axis] += value & 1 ? ~(value >> 1) : value >> 1
    if (axis) points.push({ lat: sums[0] / 1e5, lng: sums[1] / 1e5 })
  }
  return points
}

// Leaves out points that lie within `metres` of the line between their neighbours (Douglas-Peucker).
export function simplify(points: Point[], metres = 4): Point[] {
  if (points.length < 3) return points
  const [first, last] = [points[0], points[points.length - 1]]
  const wide = 111195 * Math.cos((first.lat * Math.PI) / 180)
  const flat = (p: Point) => [(p.lng - first.lng) * wide, (p.lat - first.lat) * 111195]
  const [ex, ey] = flat(last)
  const length = ex * ex + ey * ey
  let far = 0
  let most = metres
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = flat(points[i])
    const part = length ? Math.max(0, Math.min(1, (x * ex + y * ey) / length)) : 0
    const away = Math.hypot(x - part * ex, y - part * ey)
    if (away > most) [far, most] = [i, away]
  }
  if (!far) return [first, last]
  return [
    ...simplify(points.slice(0, far + 1), metres).slice(0, -1),
    ...simplify(points.slice(far), metres),
  ]
}

type Answer = {
  code?: string
  routes?: { legs: { distance: number; steps: { geometry: string }[] }[] }[]
}
// Asks an OSRM server for the way through all places in their order. Nothing but the places is sent.
export async function findRoads(server: string, places: Point[]): Promise<RoadLeg[]> {
  const list = places.map(({ lat, lng }) => `${lng},${lat}`).join(';')
  const asked = 'overview=false&steps=true&geometries=polyline&continue_straight=false'
  const url = `${server.replace(/\/$/, '')}/route/v1/driving/${list}?${asked}`
  const answer = (await (
    await fetchFixed(url, { headers: { 'User-Agent': 'CampusWeave school bus routes' } })
  ).json()) as Answer
  const legs = answer.code === 'Ok' ? answer.routes?.[0]?.legs : undefined
  if (legs?.length !== places.length - 1) throw Error('The routing server gave no way')
  return legs.map(({ distance, steps }) => ({
    km: distance / 1000,
    line: encodeLine(simplify(steps.flatMap((x) => decodeLine(x.geometry)))),
  }))
}
