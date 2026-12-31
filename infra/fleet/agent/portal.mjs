// How an agent talks to the owner portal. It always calls out, so a server needs no open port for it.
import { createHash, createPrivateKey, generateKeyPairSync, sign } from 'node:crypto'

const post = async (url, body, headers = {}) => {
  const answer = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  })
  const text = await answer.text()
  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw Error(`The portal gave no proper answer (${answer.status}).`)
  }
  if (!answer.ok) throw Error(data.message ?? `The portal refused (${answer.status}).`)
  return data
}

// A key that only this server has, and the one-time code that ties it to its entry in the portal.
export async function join(api, code) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const key = publicKey.export({ format: 'der', type: 'spki' }).toString('base64url')
  const { id, name } = await post(api + '/fleet/join', JSON.stringify({ code, key }))
  return { api, id, name, key: privateKey.export({ format: 'pem', type: 'pkcs8' }) }
}

let last = 0
export function signed(identity, path, body) {
  // Always later than the one before, because the portal takes each moment once.
  last = Math.max(Date.now(), last + 1)
  const digest = createHash('sha256').update(body).digest('hex')
  const text = [identity.id, last, path, digest].join('\n')
  const signature = sign(null, Buffer.from(text), createPrivateKey(identity.key))
  return `${identity.id}.${last}.${signature.toString('base64url')}`
}
export function portal(identity) {
  const send = (path, data) => {
    const body = JSON.stringify(data)
    return post(identity.api + path, body, { 'x-campus-agent': signed(identity, path, body) })
  }
  return {
    ask: async (report) => (await send('/fleet/poll', { report })).job,
    tell: (job, progress) => send('/fleet/jobs/' + job, progress),
  }
}
