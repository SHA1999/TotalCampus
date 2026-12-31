import { once } from 'node:events'
import { createServer } from 'node:http'

// A small S3 store in memory that knows one key, GOODKEY.
export async function s3Store() {
  const objects = new Map()
  const server = createServer(async (req, res) => {
    let body = Buffer.alloc(0)
    for await (const part of req) body = Buffer.concat([body, part])
    const path = req.url.split('?')[0]
    const answer = (status, content = '') => res.writeHead(status).end(content)
    if (!req.headers.authorization?.includes('Credential=GOODKEY/')) return answer(403)
    if (req.method === 'PUT') return (objects.set(path, body), answer(200))
    if (req.method === 'DELETE') return (objects.delete(path), answer(204))
    return objects.has(path) ? answer(200, objects.get(path)) : answer(404)
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  return {
    objects,
    endpoint: 'http://127.0.0.1:' + server.address().port,
    close() {
      server.closeAllConnections()
      server.close()
    },
  }
}
