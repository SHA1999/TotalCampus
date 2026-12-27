import { randomUUID } from 'node:crypto'
import type { LoggerService } from '@nestjs/common'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { log, resume, type Facts } from '@campus/monitoring'
import { answered } from '@campus/monitoring/metrics'

const slowAfter = 1000
// Writing with AI and sending a video take long by nature, so they say nothing about the server.
const longByNature = /^\/(ai|learning\/media)(\/|$)/
// Asked every few seconds by every open map or page. A line for each would hide everything else.
const routine =
  /^\/(health|auth\/session|portal\/buses|portal\/students\/:id\/bus|transport\/buses|driver\/buses|driver\/trips\/:id\/position|learning\/media\/.*)$/

export const isSlow = (route: string, ms: number) => ms > slowAfter && !longByNature.test(route)
export const worthALine = (route: string, status: number, ms: number) =>
  status >= 400 || isSlow(route, ms) || !routine.test(route)

// Gives every request a number, and writes one line when it is answered. Everything that the code logs
// meanwhile carries the same number. Install it before anything that can refuse a request.
export function installWatch(server: FastifyInstance) {
  const asked = new WeakMap<FastifyRequest, Facts>()
  server.addHook('onRequest', (request, reply, done) => {
    // Always our own. A number from outside could be anything.
    const facts: Facts = { request: randomUUID() }
    asked.set(request, facts)
    reply.header('X-Request-Id', facts.request)
    resume(facts, done)
  })
  // Reading a body ends the first context, so the handler gets it again.
  server.addHook('preValidation', (request, _reply, done) => {
    resume(asked.get(request) ?? {}, done)
  })
  server.addHook('onResponse', (request, reply, done) => {
    const facts = asked.get(request)
    // The pattern of the address. An address that matches nothing is not repeated.
    const route = request.routeOptions.url ?? 'unknown'
    const ms = Math.round(reply.elapsedTime)
    const status = reply.statusCode
    answered({
      school: facts?.school,
      area: route.split('/')[1]?.replace(/[^\w-]/g, '') || 'other',
      status,
      ms,
      slow: isSlow(route, ms),
    })
    if (worthALine(route, status, ms)) {
      const all = { ...facts, method: request.method, route, status, ms }
      if (status >= 500) log.error('Request failed', all)
      else if (isSlow(route, ms)) log.warn('Slow request', all)
      else log.info('Request', all)
    }
    done()
  })
}

// What the framework itself reports. Its messages can repeat what a person sent, so only errors keep a
// trace of where they happened.
const said = (message: unknown) => (message instanceof Error ? { err: message } : {})
export const frameworkLog: LoggerService = {
  log: () => undefined,
  warn: (message: unknown) => log.warn('Framework warning', said(message)),
  error: (message: unknown) => log.error('Unexpected error', said(message)),
}
