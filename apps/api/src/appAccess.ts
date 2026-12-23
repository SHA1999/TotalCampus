import type { FastifyInstance } from 'fastify'

// The phone app's screens live inside the app, so its requests come from these fixed origins.
const phones = ['https://localhost', 'capacitor://localhost']
// Cookies are never allowed across origins. The app proves who it is with its own ticket.
export function allowPhoneApp(server: FastifyInstance) {
  server.addHook('onRequest', async (request, reply) => {
    const { origin } = request.headers
    if (!origin || !phones.includes(origin)) return
    reply.headers({
      'Access-Control-Allow-Origin': origin,
      Vary: 'Origin',
    })
    if (request.method !== 'OPTIONS') return
    return reply
      .code(204)
      .headers({
        'Access-Control-Allow-Methods': 'GET, POST',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Campus-Request',
        'Access-Control-Max-Age': '7200',
      })
      .send()
  })
}
