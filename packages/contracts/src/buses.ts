import { z } from 'zod'

export const tripDirections = ['Pickup', 'Drop'] as const
export type TripDirection = (typeof tripDirections)[number]

const id = z.uuid().toLowerCase()
export const mapPlace = z.strictObject({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
})
export type MapPlace = z.infer<typeof mapPlace>

export const schoolPlaceCommand = mapPlace.extend({
  // The main branch when left out.
  branchId: id.optional(),
  version: z.number().int().nonnegative(),
})
export const startTripCommand = z.strictObject({
  id,
  routeId: id,
  direction: z.enum(tripDirections),
})
export const busPositionCommand = mapPlace.extend({
  heading: z.number().min(0).max(360).nullable().default(null),
})
// How many stops are behind the bus.
export const busProgressCommand = z.strictObject({ passed: z.number().int().min(0).max(41) })
export type SchoolPlaceCommand = z.input<typeof schoolPlaceCommand>
export type StartTripCommand = z.input<typeof startTripCommand>
export type BusPositionCommand = z.input<typeof busPositionCommand>
export type BusProgressCommand = z.input<typeof busProgressCommand>

export type BusStop = {
  name: string
  // The planned time. The school at the end of a morning trip has none.
  time: string | null
  place: MapPlace | null
  school: boolean
  // From the bus, along the stops in between. Null when a location is missing.
  km: number | null
  minutes: number | null
  // Students who use the stop. Only the driver and staff see it.
  riders: number | null
}
// Encoded polylines along the roads: what the bus has driven and what is ahead. `on` is false when the
// bus is not on that road, so the way to its next stop is a guess and `ahead` begins there.
export type BusRoad = { done: string; ahead: string; on: boolean }
export type BusTrip = {
  id: string
  direction: TripDirection
  started: string
  // Stops the bus has reached.
  passed: number
  stops: BusStop[]
  // Null until the road is known. Straight lines take its place.
  road: BusRoad | null
  // Kilometres in a straight line to the next stop, while the bus is far from its whole route. No
  // stop has a time then. Null when the bus is where it should be.
  far: number | null
  // `age` is in seconds.
  position: (MapPlace & { heading: number | null; age: number }) | null
}
export type NextTrip = {
  day: string
  direction: TripDirection
  starts: string
  // When the bus is due at the student's own stop.
  stopTime: string | null
  // True when the planned time has gone by and the driver has not started.
  late: boolean
}
export type Bus = {
  today: string
  route: { id: string; name: string; place: string; contact: string; phone: string }
  school: MapPlace | null
  // The student's own stop. Null for staff and drivers.
  stop: string | null
  trip: BusTrip | null
  next: NextTrip | null
  // The planned stops, for before a trip starts.
  stops: { name: string; pickup: string; drop: string; riders: number | null }[]
}
// `map` is the address of the map's style.
export type FamilyBus = { map: string; bus: Bus | null }
// Every bus that takes a child of the family, with the children who ride it to the same stop.
export type FamilyBuses = { map: string; buses: (Bus & { children: string[] })[] }
export type Buses = { map: string; buses: Bus[] }
export type TransportSetup = {
  map: string
  // Where each open branch is, the main branch first.
  schools: {
    branchId: string
    name: string
    main: boolean
    place: (MapPlace & { version: number }) | null
  }[]
  drivers: { login: string; name: string }[]
}
