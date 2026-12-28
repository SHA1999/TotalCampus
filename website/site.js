{
  const $ = (selector, root = document) => root.querySelector(selector)
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)]
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const store = (kind) => {
    // Storage can be missing or refused, and the page works without it.
    try {
      return window[kind]
    } catch {
      return null
    }
  }

  // ---- Waves: ribbons made of many thin lines, with dots drifting along them.
  // u runs from 0 at the left edge to 1 at the right. Every ribbon has two edges, and its lines
  // are spread between them, so the ribbon narrows and turns over wherever the edges cross.
  const looks = {
    hero: {
      lines: 40,
      dots: 80,
      stops: ['#e879f9', '#9333ea', '#5b21e6', '#4f6bff', '#38bdf8'],
      strength: 0.3,
      // How far down the ribbon rests in the middle, and how far it climbs at the sides.
      rest: (narrow) => (narrow ? 0.85 : 0.86),
      climb: (narrow) => (narrow ? 0.12 : 0.44),
      height: (narrow) => (narrow ? 0.07 : 0.13),
    },
    contact: {
      lines: 30,
      dots: 40,
      stops: ['#f5d0fe', '#ffffff', '#c7d2fe', '#a5f3fc'],
      strength: 0.3,
      rest: (narrow) => (narrow ? 0.95 : 0.8),
      climb: (narrow) => (narrow ? 0.02 : 0.2),
      height: (narrow) => (narrow ? 0.025 : 0.13),
    },
  }
  const ribbons = [
    { speed: 0.32, turns: 1.15, phase: 0.4, size: 1, lift: 0 },
    { speed: -0.24, turns: 1.45, phase: 2.6, size: 0.8, lift: 0.03 },
  ]
  const makeWaves = (canvas) => {
    const look = looks[canvas.dataset.waves]
    const pen = canvas.getContext('2d')
    const dots = Array.from({ length: look.dots }, (_, i) => ({
      // Spread evenly without looking regular.
      at: (i * 0.618) % 1,
      off: ((i * 0.377) % 1) * 2 - 1,
      size: 0.6 + ((i * 0.713) % 1) ** 3 * 2.2,
      pace: 0.004 + ((i * 0.271) % 1) * 0.008,
    }))
    let width, height, colour
    // 1 is full detail. A device that cannot keep up gets fewer lines and pixels.
    let detail = 1
    const size = () => {
      const scale = Math.min(devicePixelRatio || 1, 1 + detail)
      width = canvas.clientWidth
      height = canvas.clientHeight
      canvas.width = width * scale
      canvas.height = height * scale
      pen.setTransform(scale, 0, 0, scale, 0, 0)
      colour = pen.createLinearGradient(0, 0, width, 0)
      look.stops.forEach((stop, i) => colour.addColorStop(i / (look.stops.length - 1), stop))
    }
    const edges = (ribbon, u, t) => {
      const narrow = width < 720
      const side = (2 * u - 1) ** 2
      const turn = Math.PI * 2 * ribbon.turns * u + ribbon.phase
      const middle =
        look.rest(narrow) -
        look.climb(narrow) * side * (0.9 + 0.1 * Math.sin(t * 0.3 + u * 2)) +
        ribbon.lift +
        0.025 * Math.sin(turn * 0.8 + t * ribbon.speed)
      const wide = look.height(narrow) * ribbon.size * (0.55 + 0.75 * side)
      return [
        (middle + wide * Math.sin(turn + t * ribbon.speed)) * height,
        (middle + wide * Math.sin(turn * 1.3 + 2.2 - t * ribbon.speed * 0.8)) * height,
      ]
    }
    const draw = (t) => {
      pen.clearRect(0, 0, width, height)
      pen.strokeStyle = colour
      pen.fillStyle = colour
      pen.lineWidth = 1
      const count = Math.ceil(width / 22)
      for (const ribbon of ribbons) {
        const points = Array.from({ length: count + 1 }, (_, i) => edges(ribbon, i / count, t))
        pen.globalAlpha = 0.07
        pen.beginPath()
        points.forEach(([top], i) => pen.lineTo((i / count) * width, top))
        for (let i = count; i >= 0; i--) pen.lineTo((i / count) * width, points[i][1])
        pen.fill()
        const lines = Math.round(look.lines * detail)
        for (let n = 0; n <= lines; n++) {
          const part = n / lines
          // The lines crowd towards the edges, which makes the ribbon look round.
          const share = 0.5 - 0.5 * Math.cos(Math.PI * part)
          pen.globalAlpha = look.strength * (0.45 + 0.9 * Math.abs(part - 0.5))
          pen.beginPath()
          let before
          for (let i = 0; i <= count; i++) {
            const x = (i / count) * width
            const y = points[i][0] + (points[i][1] - points[i][0]) * share
            if (before)
              pen.quadraticCurveTo(before[0], before[1], (before[0] + x) / 2, (before[1] + y) / 2)
            else pen.moveTo(x, y)
            before = [x, y]
          }
          pen.lineTo(...before)
          pen.stroke()
        }
      }
      for (const dot of dots) {
        const u = (dot.at + t * dot.pace) % 1
        const [top, bottom] = edges(ribbons[0], u, t)
        const y = (top + bottom) / 2 + dot.off * height * 0.17 + Math.sin(t * 0.6 + dot.at * 40) * 5
        pen.globalAlpha = 0.65 * Math.min(1, u * 12, (1 - u) * 12)
        pen.beginPath()
        pen.arc(u * width, y, dot.size, 0, 7)
        pen.fill()
      }
    }
    const ease = () => {
      if (detail <= 0.4) return
      detail -= 0.3
      size()
    }
    size()
    return { el: canvas, draw, size, ease, visible: false }
  }

  // ---- Strands: one thread from each foundation, woven into the product on the right.
  const makeStrands = (svg) => {
    const ends = $$('.ends button')
    const ns = 'http://www.w3.org/2000/svg'
    const make = (name, attributes, parent) => {
      const el = document.createElementNS(ns, name)
      for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value)
      parent.append(el)
      return el
    }
    const fade = make(
      'linearGradient',
      { id: 'strand', gradientUnits: 'userSpaceOnUse' },
      make('defs', {}, svg),
    )
    for (const [offset, stop] of [
      [0, '#c026d3'],
      [0.45, '#7c3aed'],
      [1, '#3b82f6'],
    ])
      make('stop', { offset, 'stop-color': stop }, fade)
    const paths = ends.map(() => make('path', {}, svg))
    let width, height, starts
    const size = () => {
      const box = svg.getBoundingClientRect()
      width = box.width
      height = box.height
      svg.setAttribute('viewBox', `0 0 ${width || 1} ${height || 1}`)
      fade.setAttribute('x2', width)
      starts = ends.map((end) => {
        const { top, height: tall } = end.getBoundingClientRect()
        return top + tall / 2 - box.top
      })
    }
    const draw = (t) => {
      if (!width) return
      paths.forEach((path, i) => {
        path.classList.toggle('on', ends[i].getAttribute('aria-selected') === 'true')
        let line = ''
        for (let n = 0; n <= 36; n++) {
          const u = n / 36
          const ease = u * u * (3 - 2 * u)
          const goal = height / 2 + (i - 3.5) * 9
          const weave =
            Math.sin(u * Math.PI * 3.2 - t * 0.7 + i * 0.9) * 30 * Math.sin(Math.PI * u) ** 1.2
          line += `${n ? 'L' : 'M'}${(u * width).toFixed(1)} ${(starts[i] + (goal - starts[i]) * ease + weave).toFixed(1)}`
        }
        path.setAttribute('d', line)
      })
    }
    size()
    return { el: svg, draw, size, visible: false }
  }

  // ---- Motion runs only for what is on screen, and anyone can stop it.
  const scenes = [...$$('.waves').map(makeWaves), makeStrands($('.flow'))]
  const pause = $('.pause')
  const school = $('.school')
  let stopped = reduced.matches || store('localStorage')?.getItem('motion') === 'off'
  // Still pictures are drawn at this moment too, when the ribbons are nicely open.
  let clock = 6
  let last = 0
  let frame = 0
  let slow = 0
  const tick = (now) => {
    const passed = now - last
    clock += Math.min(0.05, passed / 1000)
    last = now
    // Half a second below 40 frames a second is a device that needs less to draw.
    slow = passed > 25 && passed < 500 ? slow + passed : Math.max(0, slow - passed)
    if (slow > 500) {
      slow = 0
      for (const scene of scenes) scene.ease?.()
    }
    const seen = scenes.filter((scene) => scene.visible)
    for (const scene of seen) scene.draw(clock)
    frame = seen.length ? requestAnimationFrame(tick) : 0
  }
  const run = () => {
    cancelAnimationFrame(frame)
    frame = 0
    document.documentElement.classList.toggle('still', stopped)
    if (stopped) {
      school.pauseAnimations()
      for (const scene of scenes) scene.draw(clock)
    } else {
      school.unpauseAnimations()
      last = performance.now()
      frame = requestAnimationFrame(tick)
    }
    for (const img of $$('[data-logo]')) {
      const src = stopped ? 'assets/logo-still.svg' : 'assets/logo.svg'
      if (img.getAttribute('src') !== src) img.src = src
    }
    pause.textContent = stopped ? 'Play motion' : 'Pause motion'
  }
  pause.addEventListener('click', () => {
    stopped = !stopped
    store('localStorage')?.setItem('motion', stopped ? 'off' : 'on')
    run()
  })
  reduced.addEventListener('change', () => {
    stopped = reduced.matches
    run()
  })
  const seen = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries)
      scenes.find((scene) => scene.el === target).visible = isIntersecting
    run()
  })
  for (const scene of scenes) seen.observe(scene.el)
  const resized = new ResizeObserver(() => {
    for (const scene of scenes) {
      scene.size()
      scene.draw(clock)
    }
  })
  for (const scene of scenes) resized.observe(scene.el)
  run()

  // ---- Menu on narrow screens
  const top = $('.top')
  const menu = $('.menu')
  const toggle = (open) => {
    top.classList.toggle('open', open)
    menu.setAttribute('aria-expanded', String(open))
    menu.textContent = open ? 'Close' : 'Menu'
  }
  menu.addEventListener('click', () => toggle(!top.classList.contains('open')))
  $('#menu').addEventListener('click', (e) => e.target.closest('a') && toggle(false))
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !top.classList.contains('open')) return
    toggle(false)
    menu.focus()
  })

  // ---- The school year: the screen follows the step you are reading.
  const story = $('.story')
  const steps = $$('.story li')
  const screens = document.createElement('div')
  screens.className = 'screens'
  screens.setAttribute('aria-hidden', 'true')
  const wide = matchMedia('(min-width: 900px)')
  const fill = () => {
    if (!wide.matches || screens.childElementCount) return
    for (const step of steps) {
      const img = $('img', step).cloneNode()
      img.alt = ''
      img.loading = 'eager'
      screens.append(img)
    }
    story.append(screens)
    show(0)
  }
  let current = -1
  const show = (next) => {
    if (next === current) return
    steps.forEach((step, i) => step.classList.toggle('on', i === next))
    const images = [...screens.children]
    images.forEach((img, i) => {
      img.classList.toggle('was', i === current)
      img.classList.toggle('on', i === next)
      img.style.zIndex = i === next ? 2 : i === current ? 1 : 0
    })
    current = next
  }
  const thread = document.createElement('div')
  thread.className = 'thread'
  $('ol', story).append(thread)
  let queued = false
  const read = () => {
    queued = false
    const box = $('ol', story).getBoundingClientRect()
    const line = innerHeight * 0.55
    const part = Math.min(1, Math.max(0, (line - box.top) / box.height))
    thread.style.clipPath = `inset(0 0 ${100 - part * 100}% 0)`
    if (wide.matches) {
      const at = steps.findLastIndex((step) => step.getBoundingClientRect().top < line)
      show(Math.max(0, at))
    }
  }
  const place = () => {
    // The screen sits in the middle of the window, level with the words of the step beside it.
    const { offsetHeight: height } = screens
    const gap = Math.max(0, (steps[0].offsetHeight - height) / 2)
    screens.style.setProperty('--stick', Math.max(88, (innerHeight + 72 - height) / 2) + 'px')
    screens.style.setProperty('--gap', gap + 'px')
  }
  const queue = () => {
    if (!queued) requestAnimationFrame(read)
    queued = true
  }
  fill()
  place()
  read()
  wide.addEventListener('change', () => {
    fill()
    place()
    queue()
  })
  addEventListener('resize', place)
  addEventListener('scroll', queue, { passive: true })
  addEventListener('resize', queue)

  // ---- Tabs: the people at school, and the eight foundations
  for (const list of $$('[role=tablist]')) {
    const tabs = $$('[role=tab]', list)
    const pick = (tab, focus) => {
      for (const other of tabs) {
        const on = other === tab
        const panel = document.getElementById(other.getAttribute('aria-controls'))
        panel.classList.toggle('fresh', on && panel.hidden)
        other.setAttribute('aria-selected', String(on))
        other.tabIndex = on ? 0 : -1
        panel.hidden = !on
      }
      if (focus) tab.focus()
      if (stopped) scenes.at(-1).draw(clock)
    }
    list.addEventListener('click', (e) => {
      const tab = e.target.closest('[role=tab]')
      if (tab) pick(tab)
    })
    list.addEventListener('keydown', (e) => {
      const at = tabs.indexOf(document.activeElement)
      const to = {
        ArrowRight: at + 1,
        ArrowDown: at + 1,
        ArrowLeft: at - 1,
        ArrowUp: at - 1,
        Home: 0,
        End: tabs.length - 1,
      }[e.key]
      if (to === undefined) return
      e.preventDefault()
      pick(tabs[(to + tabs.length) % tabs.length], true)
    })
    pick(tabs[0])
    $$('.fresh').forEach((el) => el.classList.remove('fresh'))
  }

  // ---- Ribbons that are drawn once, when they are reached
  const once = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries)
        if (isIntersecting) {
          target.classList.add('in')
          once.unobserve(target)
        }
    },
    { threshold: 0.35 },
  )
  once.observe($('.product'))
  once.observe($('.process ol'))

  // ---- Enquiry form
  for (const link of $$('[data-topic]'))
    link.addEventListener(
      'click',
      () => (document.getElementById(link.dataset.topic).checked = true),
    )
  const form = $('#enquiry')
  const status = $('.status', form)
  const draft = store('sessionStorage')
  const values = () => Object.fromEntries(new FormData(form))
  try {
    for (const [name, value] of Object.entries(JSON.parse(draft?.getItem('enquiry') || '{}')))
      if (form.elements[name]) form.elements[name].value = value
  } catch {
    draft?.removeItem('enquiry')
  }
  const messages = {
    name: () => 'Enter your name.',
    email: (field) =>
      field.validity.valueMissing
        ? 'Enter your work email.'
        : 'Enter a full email address, such as name@company.com.',
    message: () => 'Tell us in a line or two what you need.',
  }
  const check = (field) => {
    const bad = !field.value.trim() || !field.validity.valid
    $(`#${field.id}-error`).textContent = bad ? messages[field.id](field) : ''
    field.setAttribute('aria-invalid', String(bad))
    return !bad
  }
  form.addEventListener('input', (e) => {
    draft?.setItem('enquiry', JSON.stringify(values()))
    if (e.target.getAttribute('aria-invalid') === 'true') check(e.target)
  })
  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    status.textContent = ''
    const wrong = Object.keys(messages)
      .map((name) => form.elements[name])
      .filter((field) => !check(field))
    if (wrong.length) return wrong[0].focus()
    const { endpoint, email } = form.dataset
    const button = $('button', form)
    const body = values()
    if (endpoint) {
      button.disabled = true
      button.textContent = 'Sending'
      try {
        const reply = await fetch(endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })
        if (!reply.ok) throw Error(reply.status)
        form.reset()
        draft?.removeItem('enquiry')
        status.textContent = 'Enquiry sent. We will reply to your work email.'
      } catch {
        status.textContent =
          'The enquiry did not go through. Your message is still here, so check your connection and send it again.'
      }
      button.disabled = false
      button.textContent = 'Send enquiry'
    } else if (email) {
      const link = document.createElement('a')
      const text = `${body.message}\n\n${body.name}\n${body.email}`
      link.href = `mailto:${email}?subject=${encodeURIComponent(body.topic)}&body=${encodeURIComponent(text)}`
      link.textContent = email
      status.append('Your email app opens with the message. You can also write to ', link, '.')
      link.click()
    } else
      status.textContent =
        'This form is not connected to an inbox yet, so nothing was sent. Your message is still here.'
  })

  $('#year').textContent = new Date().getFullYear()
}
