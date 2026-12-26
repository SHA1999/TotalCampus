import { lookup as resolve, type LookupAddress } from 'node:dns'
import { request } from 'node:https'
import { BlockList, isIP } from 'node:net'
import { AiFailed, longest, mostTokens, readJson, tokens, troubleOf, type AiAdapter } from './types'

// Addresses inside the server's own network. An administrator types the web address of a custom provider,
// so without this check it could be pointed at the database or at the cloud's own metadata service.
const inside = new BlockList()
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
] as const)
  inside.addSubnet(net, bits, 'ipv4')
const outside = new BlockList()
outside.addSubnet('2000::', 3, 'ipv6')
// These carry an IPv4 address inside an IPv6 one, which could be a private one.
for (const [net, bits] of [
  ['2001::', 32],
  ['2002::', 16],
] as const)
  inside.addSubnet(net, bits, 'ipv6')

export function publicAddress(ip: string) {
  const family = isIP(ip)
  if (family === 4) return !inside.check(ip, 'ipv4')
  return family === 6 && outside.check(ip, 'ipv6') && !inside.check(ip, 'ipv6')
}
export function customUrl(address: string, path: string) {
  let url: URL
  try {
    url = new URL(address.replace(/\/+$/, '') + path)
  } catch {
    throw new AiFailed('Down')
  }
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (url.protocol !== 'https:' || url.username || url.password || isIP(host))
    throw new AiFailed('Down')
  return url
}

const largest = 2_000_000
// The connection goes to the same address that was checked, so a name cannot change its answer in between.
function send(url: URL, key: string, body?: object, patience = longest) {
  return new Promise<{ status: number; data: any }>((done, fail) => {
    const down = () => fail(new AiFailed('Down'))
    const call = request(
      url,
      {
        method: body ? 'POST' : 'GET',
        headers: {
          authorization: 'Bearer ' + key,
          accept: 'application/json',
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        signal: AbortSignal.timeout(body ? patience : 15000),
        lookup: (host, options, found) =>
          resolve(host, { ...options, all: true }, (err, list: LookupAddress[]) => {
            const [first] = list ?? []
            if (err || !first || !list.every((x) => publicAddress(x.address)))
              return found(err ?? Error('This address is not public.'), '', 0)
            if (options.all) return found(null, list)
            found(null, first.address, first.family)
          }),
      },
      (response) => {
        const chunks: Buffer[] = []
        let size = 0
        response.on('data', (chunk: Buffer) => {
          size += chunk.length
          if (size > largest) call.destroy(Error('The answer is too long.'))
          else chunks.push(chunk)
        })
        response.on('error', down)
        response.on('end', () => {
          const status = response.statusCode ?? 0
          let data
          try {
            data = JSON.parse(Buffer.concat(chunks).toString())
          } catch {
            data = undefined
          }
          done({ status, data })
        })
      },
    )
    call.on('error', down)
    call.end(body && JSON.stringify(body))
  })
}
const checked = ({ status, data }: { status: number; data: any }) => {
  if (status !== 200)
    throw new AiFailed(status >= 300 && status < 400 ? 'Down' : troubleOf(status), status)
  if (!data || typeof data !== 'object') throw new AiFailed('Unreadable')
  return data
}

// Any service that follows the widely copied "chat completions" format.
export const customWith = (post: typeof send): AiAdapter => ({
  async models({ key, address }) {
    const result = await post(customUrl(address, '/models'), key)
    // Some services have no list. The administrator then types the model's name.
    if (result.status === 404) return []
    const { data } = checked(result)
    return Array.isArray(data)
      ? data
          .filter((x) => typeof x?.id === 'string' && x.id.length <= 120)
          .slice(0, 500)
          .map((x) => ({ id: x.id, name: x.id }))
      : []
  },
  async ask({ key, address }, { model, system, prompt, name, schema, patience }) {
    const url = customUrl(address, '/chat/completions')
    const body = {
      model,
      max_tokens: mostTokens,
      messages: [
        {
          role: 'system',
          content: `${system}\n\nReply with JSON only. It must follow this JSON Schema:\n${JSON.stringify(schema)}`,
        },
        { role: 'user', content: prompt },
      ],
    }
    const format = { type: 'json_schema', json_schema: { name, schema, strict: true } }
    let result = await post(url, key, { ...body, response_format: format }, patience)
    // Not every service can enforce a schema. The instructions above still describe it.
    if (result.status === 400 || result.status === 422)
      result = await post(url, key, body, patience)
    const reply = checked(result)
    const [choice] = reply.choices ?? []
    if (choice?.finish_reason === 'length') throw new AiFailed('Long')
    if (choice?.finish_reason === 'content_filter' || choice?.message?.refusal)
      throw new AiFailed('Declined')
    return {
      answer: readJson(choice?.message?.content),
      tokensIn: tokens(reply.usage?.prompt_tokens),
      tokensOut: tokens(reply.usage?.completion_tokens),
    }
  },
})
export const custom = customWith(send)
