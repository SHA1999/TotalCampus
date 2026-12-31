import { createHash } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'
import { Client, type ClientChannel } from 'ssh2'

export type SshTarget = {
  host: string
  port: number
  user: string
  password: string
  privateKey: string
  passphrase: string
  // The key that the server showed last time. Another one is refused.
  fingerprint: string
}
// A sentence that may be shown to the person who asked.
export class SshProblem extends Error {}

// Addresses of this machine itself and of a cloud provider's internal service, which hands out secrets.
const never = new BlockList()
never.addSubnet('127.0.0.0', 8)
never.addSubnet('0.0.0.0', 8)
never.addSubnet('169.254.0.0', 16)
never.addAddress('::1', 'ipv6')
never.addAddress('::', 'ipv6')
never.addSubnet('fe80::', 10, 'ipv6')

const reasons: [RegExp, string][] = [
  [
    /authentication methods failed/i,
    'The server refused this user with this password or key. Check them, and that this kind of sign-in is allowed.',
  ],
  [/ECONNREFUSED/, 'Nothing answers on this port. Check the SSH port.'],
  [
    /ETIMEDOUT|Timed out|EHOSTUNREACH|ENETUNREACH/i,
    'The server does not answer. Check its address, and that its firewall lets this portal reach the SSH port.',
  ],
  [/passphrase/i, 'The private key needs its passphrase, or the passphrase is wrong.'],
  [
    /privateKey|key format/i,
    'This is not a private key. Paste the whole file, with its first and last line.',
  ],
]
function explain(err: unknown) {
  if (err instanceof SshProblem) return err
  const text =
    String((err as Error)?.message) + ' ' + String((err as { code?: string })?.code ?? '')
  return new SshProblem(
    reasons.find(([pattern]) => pattern.test(text))?.[1] ??
      'The connection to the server was lost.',
  )
}

// Runs one script on a server as its administrator and gives back every line that it prints. The script goes
// into a file that only the user can read, so nothing in it shows up in the list of processes.
export async function runScript(
  target: SshTarget,
  script: string,
  {
    line,
    connected,
    minutes = 30,
  }: {
    line: (text: string) => void
    connected: (fingerprint: string) => void
    minutes?: number
  },
): Promise<void> {
  const found = await lookup(target.host).catch(() => {
    throw new SshProblem('This address does not exist. Check its spelling.')
  })
  if (never.check(found.address, isIP(found.address) === 6 ? 'ipv6' : 'ipv4'))
    throw new SshProblem('This address belongs to the portal itself or to its provider.')
  const client = new Client()
  let changed = false
  const failed = new Promise<never>((_, fail) => {
    client.on('error', (err) =>
      fail(
        changed
          ? new SshProblem(
              'The server shows another key than last time. If it was rebuilt, remove it here and set it up again.',
            )
          : explain(err),
      ),
    )
    client.on('close', () => fail(new SshProblem('The connection to the server was lost.')))
  })
  failed.catch(() => undefined)
  const limit = setTimeout(() => client.destroy(), minutes * 60000)
  const run = async (command: string, input: string, each?: (text: string) => void) => {
    const stream = await new Promise<ClientChannel>((done, fail) =>
      client.exec(command, (err, channel) => (err ? fail(explain(err)) : done(channel))),
    )
    let out = ''
    let rest = ''
    const ended = new Promise<number | null>((done) => stream.on('close', done))
    stream.stderr.resume()
    stream.setEncoding('utf8')
    stream.on('data', (text: string) => {
      if (!each) return void (out = (out + text).slice(0, 10000))
      const lines = (rest + text).split('\n')
      rest = lines.pop()!.slice(-2000)
      lines.forEach(each)
    })
    stream.end(input)
    const code = await Promise.race([ended, failed])
    if (each && rest) each(rest)
    return { code, out: out.trim() }
  }
  try {
    const ready = new Promise<void>((done) => client.once('ready', done))
    try {
      client.connect({
        host: found.address,
        port: target.port,
        username: target.user,
        ...(target.privateKey
          ? {
              privateKey: target.privateKey.trim() + '\n',
              passphrase: target.passphrase || undefined,
            }
          : { password: target.password }),
        readyTimeout: 20000,
        keepaliveInterval: 15000,
        hostVerifier: (key: Buffer) => {
          const seen =
            'SHA256:' + createHash('sha256').update(key).digest('base64').replace(/=+$/, '')
          changed = !!target.fingerprint && seen !== target.fingerprint
          if (!changed) connected(seen)
          return !changed
        },
      })
    } catch (err) {
      throw explain(err)
    }
    await Promise.race([ready, failed])
    const root = target.user === 'root'
    if (!root && (await run('sudo -n true', '')).code !== 0) {
      if (!target.password)
        throw new SshProblem(
          `${target.user} may not run commands as administrator without a password.`,
        )
      if ((await run("sudo -S -p '' true", target.password + '\n')).code !== 0)
        throw new SshProblem(`${target.user} may not run commands as administrator (sudo).`)
    }
    const file = await run('umask 077; f=$(mktemp) && cat > "$f" && echo "$f"', script)
    if (file.code !== 0 || !/^\/[\w./-]+$/.test(file.out))
      throw new SshProblem('The server could not save the installer. Is its disk full?')
    const { code } = root
      ? await run('sh ' + file.out, '', line)
      : target.password
        ? await run(`sudo -S -p '' sh ${file.out}`, target.password + '\n', line)
        : await run(`sudo -n sh ${file.out}`, '', line)
    await run('rm -f ' + file.out, '').catch(() => undefined)
    if (code !== 0) throw new SshProblem('The installer stopped before it was done.')
  } finally {
    clearTimeout(limit)
    client.end()
  }
}
