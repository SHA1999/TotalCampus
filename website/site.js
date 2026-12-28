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

  // ---- Hero: three threads of a school day, woven through the logo.
  // x is where a message rests, gap is the distance to the next one, both in logo units. They keep
  // the words clear of the ribbon panels in front of that thread. Phones crop the logo, so they
  // have shorter words in places of their own.
  const threads = {
    a: {
      y: 146,
      gap: 300,
      wide: {
        x: 196,
        words: [
          'New enquiry for Class 5',
          'Homework handed in: Fractions',
          'Library book shared with Class 6',
          'Campus visit booked for Friday',
        ],
      },
      phone: {
        x: 238,
        words: [
          'New enquiry, Class 5',
          'Homework handed in',
          'Library book added',
          'Campus visit booked',
        ],
      },
    },
    b: {
      y: 203,
      gap: 430,
      wide: {
        x: 480,
        words: [
          'Bus 2 is four minutes away',
          'Register saved for Class 5 A',
          'Results published for Class 8',
        ],
      },
      phone: { x: 313, words: ['Bus 2 is near', 'Register in', 'Results out'] },
    },
    c: {
      y: 260,
      gap: 306,
      wide: {
        x: 354,
        words: [
          '₹12,500 received, receipt sent',
          'Leave approved for Monday',
          'Payroll posted to accounts',
          'Notice sent to all parents',
        ],
      },
    },
  }
  const art = $('#loom-w')
  const narrow = matchMedia('(max-width: 720px)')
  const rows = Object.entries(threads).map(([name, thread]) => ({
    ...thread,
    el: $(`.weft.${name} .words`),
    step: 0,
  }))
  const write = () => {
    const band = parseFloat(getComputedStyle(art).getPropertyValue('--band'))
    for (const row of rows) {
      const { x, words } = (narrow.matches && row.phone) || row.wide
      row.words = words
      row.step = 0
      row.el.replaceChildren()
      move(row, false)
      // Enough copies to fill a wide screen on both sides of every resting place.
      for (let i = -3; i < words.length + 5; i++) {
        const text = document.createElementNS('http://www.w3.org/2000/svg', 'text')
        text.textContent = words[(i + words.length * 3) % words.length]
        text.setAttribute('x', x + i * row.gap)
        text.setAttribute('y', row.y + band / 2 + (narrow.matches ? 3.5 : 2.6))
        row.el.append(text)
      }
    }
  }
  const move = (row, animate) => {
    row.el.style.transition = animate ? '' : 'none'
    row.el.style.transform = `translateX(${-row.step * row.gap}px)`
  }
  write()
  narrow.addEventListener('change', write)
  const advance = (row) => {
    if (row.step === row.words.length) {
      row.step = 0
      move(row, false)
      row.el.getBoundingClientRect()
    }
    row.step++
    move(row, true)
  }

  // ---- Motion runs only while the hero is on screen, and anyone can stop it.
  const pause = $('.pause')
  let stopped = reduced.matches || store('localStorage')?.getItem('motion') === 'off'
  let visible = true
  let timers = []
  const run = () => {
    const on = !stopped && visible && !document.hidden
    timers.forEach(clearInterval)
    timers = on ? rows.map((row, i) => setInterval(() => advance(row), 5400 + i * 700)) : []
    if (on) art.unpauseAnimations()
    else art.pauseAnimations()
    for (const img of $$('[data-logo]')) {
      const src = stopped ? 'assets/logo-still.svg' : 'assets/logo.svg'
      if (img.getAttribute('src') !== src) img.src = src
    }
    pause.textContent = stopped ? 'Play motion' : 'Pause motion'
  }
  pause.removeAttribute('aria-pressed')
  pause.addEventListener('click', () => {
    stopped = !stopped
    store('localStorage')?.setItem('motion', stopped ? 'off' : 'on')
    run()
  })
  reduced.addEventListener('change', () => {
    stopped = reduced.matches
    run()
  })
  document.addEventListener('visibilitychange', run)
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    run()
  }).observe(art)
  run()

  // The masks are only for drawing the logo. Without them the colours are cheaper to animate.
  const clear = () => $$('[mask]', art).forEach((el) => el.removeAttribute('mask'))
  const last = $('.d3')
  if (reduced.matches) clear()
  else last.addEventListener('animationend', clear, { once: true })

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

  // ---- Tabs: the people at school, and the eight foundations on the loom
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
    }
    list.addEventListener('click', (e) => {
      const tab = e.target.closest('[role=tab]')
      if (tab) pick(tab)
    })
    list.addEventListener('keydown', (e) => {
      const at = tabs.indexOf(document.activeElement)
      const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[e.key]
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
  once.observe($('.loom'))
  once.observe($('.process ol'))

  // ---- Enquiry form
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
