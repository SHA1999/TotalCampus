// Draws what the page around it sends, and tells that page what happens on the map.
//   In:  { type: 'show', style, stops, school, road, bus, pad }  the route and the bus
//        { type: 'center' }                                go back to the bus
//   Out: ready, moved (someone dragged the map), picked (lat and lng), failed (no map pictures)
;(() => {
  const app = window.ReactNativeWebView
  const send = (message) =>
    app
      ? app.postMessage(JSON.stringify(message))
      : window.parent.postMessage({ map: true, ...message }, window.location.origin)
  const pick = new URLSearchParams(window.location.search).has('pick')
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  // Shown when the map pictures cannot load, so the bus and the stops still appear.
  // The style "plain" chooses it, so a test needs no map service.
  const plain = {
    version: 8,
    sources: {},
    layers: [{ id: 'ground', type: 'background', paint: { 'background-color': '#e9eef0' } }],
  }
  const drawing = `<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="13" y="3" width="22" height="42" rx="6" fill="#efa51f"/><rect x="13" y="3" width="22" height="42" rx="6" fill="none" stroke="#fff" stroke-width="2"/><path d="M16 12q8-5 16 0v5H16z" fill="#0f1b33"/><rect x="17" y="21" width="14" height="16" rx="2" fill="#ffd27a"/><rect x="17" y="39" width="14" height="3" rx="1" fill="#0f1b33"/></svg>`

  let map
  let ready = false
  let shown
  let following = true
  let framed = false
  let marks = []
  let bus
  let frame = 0
  let looks = ''

  const point = ({ lat, lng }) => [lng, lat]
  const element = (kind, text, label) => {
    const el = document.createElement('div')
    el.className = kind
    if (text) el.textContent = text
    if (label) {
      const name = document.createElement('b')
      name.textContent = label
      el.append(name)
    }
    return el
  }
  // The way from one place to another in degrees, where north is 0.
  const turn = (a, b) => {
    const r = Math.PI / 180
    const y = Math.sin((b[0] - a[0]) * r) * Math.cos(b[1] * r)
    const x =
      Math.cos(a[1] * r) * Math.sin(b[1] * r) -
      Math.sin(a[1] * r) * Math.cos(b[1] * r) * Math.cos((b[0] - a[0]) * r)
    return (Math.atan2(y, x) / r + 360) % 360
  }

  function start(style) {
    map = new maplibregl.Map({
      container: 'map',
      style: style === 'plain' ? plain : style,
      center: [79, 21.5],
      zoom: 3.6,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
    })
    map.touchZoomRotate.disableRotation()
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left')
    if (pick) map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
    let loaded = false
    const fall = () => {
      if (loaded) return
      loaded = true
      map.setStyle(plain)
      send({ type: 'failed' })
    }
    const wait = setTimeout(fall, 12000)
    map.on('style.load', () => {
      loaded = true
      clearTimeout(wait)
      ready = true
      draw()
    })
    map.on('error', fall)
    map.on('dragstart', () => {
      following = false
      send({ type: 'moved' })
    })
    if (pick)
      map.on('click', ({ lngLat }) => {
        const { lat, lng } = lngLat.wrap()
        send({ type: 'picked', lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) })
      })
  }

  // Reads a line along the roads, an encoded polyline with five decimals.
  function decode(text) {
    const points = []
    const sums = [0, 0]
    for (let i = 0, axis = 0; i < text.length; axis = 1 - axis) {
      let value = 0
      let byte = 32
      for (let shift = 0; byte >= 32; shift += 5) {
        byte = text.charCodeAt(i++) - 63
        value |= (byte & 31) << shift
      }
      sums[axis] += value & 1 ? ~(value >> 1) : value >> 1
      if (axis) points.push([sums[1] / 1e5, sums[0] / 1e5])
    }
    return points
  }

  function line() {
    const places = shown.stops.filter((x) => x.place)
    const behind = places.filter((x) => x.state === 'done').map((x) => point(x.place))
    const front = places.filter((x) => x.state !== 'done').map((x) => point(x.place))
    const from = shown.bus ? [point(shown.bus)] : behind.slice(-1)
    const feature = (coordinates, state) => ({
      type: 'Feature',
      properties: { state },
      geometry: { type: 'LineString', coordinates },
    })
    const { road } = shown
    const ahead = road ? decode(road.ahead) : []
    const features = (
      road
        ? [
            feature(decode(road.done), 'done'),
            feature(ahead, 'ahead'),
            // Away from its road, the way back to it is only a guess.
            feature(road.on ? [] : [...from, ...ahead.slice(0, 1)], 'guess'),
          ]
        : [
            feature([...behind, ...(behind.length ? from : [])], 'done'),
            feature([...from, ...front], 'ahead'),
          ]
    ).filter((x) => x.geometry.coordinates.length > 1)
    const data = { type: 'FeatureCollection', features }
    const source = map.getSource('route')
    if (source) return source.setData(data)
    map.addSource('route', { type: 'geojson', data })
    const look = (id, state, paint) =>
      map.addLayer({
        id,
        type: 'line',
        source: 'route',
        filter: ['==', ['get', 'state'], state],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint,
      })
    look('route-done', 'done', { 'line-color': '#9aa6b8', 'line-width': 4 })
    look('route-edge', 'ahead', { 'line-color': '#ffffff', 'line-width': 9 })
    look('route-ahead', 'ahead', { 'line-color': '#0f6b4d', 'line-width': 5 })
    look('route-guess', 'guess', {
      'line-color': '#0f6b4d',
      'line-width': 4,
      'line-dasharray': [0.1, 2],
    })
  }

  function stops() {
    // The markers are only made again when something about them changed.
    const next = JSON.stringify([shown.stops, shown.school])
    if (next === looks) return
    looks = next
    for (const mark of marks) mark.remove()
    const add = (place, el) =>
      new maplibregl.Marker({ element: el }).setLngLat(point(place)).addTo(map)
    marks = shown.stops
      .filter((x) => x.place && x.state !== 'school')
      .map((x) => add(x.place, element('stop ' + (x.look ?? x.state), x.text, x.label)))
    if (shown.school) marks.push(add(shown.school, element('stop school', 'S', 'School')))
  }

  function drive() {
    if (!shown.bus) {
      bus?.mark.remove()
      bus = undefined
      return
    }
    const to = point(shown.bus)
    if (!bus) {
      const el = element('bus')
      el.innerHTML = drawing
      const mark = new maplibregl.Marker({ element: el, rotationAlignment: 'map' })
      // Until it moves, the bus faces its next stop.
      const next = shown.stops.find((x) => x.place && x.state !== 'done')
      bus = {
        el,
        mark: mark
          .setLngLat(to)
          .setRotation(shown.bus.heading ?? (next ? turn(to, point(next.place)) : 0))
          .addTo(map),
        at: to,
      }
    }
    bus.el.classList.toggle('quiet', !!shown.bus.quiet)
    const from = bus.at
    const far = Math.abs(to[0] - from[0]) + Math.abs(to[1] - from[1])
    if (far < 0.00002) return
    // A bus drives the way it moves. The phone's own heading is often wrong at low speed.
    const angle = turn(from, to)
    const old = bus.mark.getRotation()
    const by = ((angle - old + 540) % 360) - 180
    cancelAnimationFrame(frame)
    const begun = performance.now()
    // Glides to the new place in about the time until the next one arrives.
    const time = still || far > 0.05 ? 0 : 4500
    const step = (now) => {
      const part = time ? Math.min(1, (now - begun) / time) : 1
      const swing = time ? Math.min(1, (now - begun) / 600) : 1
      bus.at = [from[0] + (to[0] - from[0]) * part, from[1] + (to[1] - from[1]) * part]
      bus.mark.setLngLat(bus.at).setRotation(old + by * swing)
      if (part < 1) frame = requestAnimationFrame(step)
    }
    step(begun)
  }

  // Shows the bus and where it is going, clear of the panel over the map.
  function look() {
    if (!following) return
    const ahead = shown.stops.filter((x) => x.place && x.state !== 'done')
    const aim = ahead.find((x) => x.state === 'own') ?? ahead[0]
    let places = shown.bus ? [shown.bus, ...(aim ? [aim.place] : [])] : []
    if (!places.length) places = [...shown.stops.map((x) => x.place), shown.school].filter(Boolean)
    if (!places.length || (pick && framed)) return
    const box = new maplibregl.LngLatBounds()
    for (const place of places) box.extend(point(place))
    // Roads bend, so the way to that stop has to fit as well.
    if (shown.bus && aim && shown.road) {
      const way = decode(shown.road.ahead)
      const far = ([lng, lat]) => Math.hypot(lng - aim.place.lng, lat - aim.place.lat)
      const end = way.reduce((best, x, i) => (far(x) < far(way[best]) ? i : best), 0)
      for (const x of way.slice(0, end + 1)) box.extend(x)
    }
    const { top = 60, bottom = 60 } = shown.pad ?? {}
    map.fitBounds(box, {
      padding: { top, bottom, left: 56, right: 56 },
      maxZoom: 16,
      duration: framed && !still ? 900 : 0,
    })
    framed = true
  }

  function draw() {
    if (!ready || !shown) return
    // The makers of the map are named just above the panel, never under it.
    if (!pick) document.body.style.setProperty('--panel', (shown.pad?.bottom ?? 40) - 40 + 'px')
    if (!pick) line()
    stops()
    drive()
    look()
  }

  function receive(message) {
    if (message.type === 'center') {
      following = true
      return draw()
    }
    if (message.type !== 'show') return
    shown = message
    if (map) draw()
    else start(message.style)
  }
  // The app calls this from its web view.
  window.receive = receive
  window.addEventListener('message', (event) => {
    if (event.source === window.parent && event.origin === window.location.origin)
      receive(event.data)
  })
  if (pick) document.body.classList.add('pick')
  send({ type: 'ready' })
})()
