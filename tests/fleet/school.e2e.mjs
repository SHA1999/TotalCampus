// "Set up a server" from the owner portal, for real: an empty Ubuntu machine with nothing but SSH gets Docker,
// the agent, the database, the sign-in and the app, and then its school, for the ERP and the family portal only.
// The machine is a container that runs systemd. The first administrator signs in through its own Keycloak.
//   TC_FLEET_IMAGE=campusweave:test pnpm test:fleet      (without it, the image is built first)
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto'
import { chownSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { createAgent, fileStore, memoryStore } from '../../infra/fleet/agent/agent.mjs'
import { docker } from '../../infra/fleet/agent/docker.mjs'
import { signRelease } from '../../infra/fleet/agent/release.mjs'

const run = (args, input) =>
  execFileSync('docker', args, { encoding: 'utf8', maxBuffer: 20e6, input, stdio: 'pipe' }).trim()
const latest = parseInt(readdirSync('packages/database/migrations').sort().at(-1), 10)
const project = 'campus-portal-test'
const machine = 'campus-new-server'
const shop = 'campus-portal-store'
const [open, locked] = ['campus-registry-open', 'campus-registry-locked']
const portal = 'http://127.0.0.1:8198'
const site = 'https://green.school.test'
// Another place with the same Keycloak image, where quay.io cannot be reached.
const { HTTPS_PROXY: proxy, TC_FLEET_CA: proxyCa, IDENTITY_IMAGE: identityImage } = process.env

test('An empty server of any provider becomes the server of a school', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'campus-portal-'))
  const compose = (...args) =>
    run([
      ...['compose', '-p', project, '--project-directory', folder],
      ...['-f', join(folder, 'compose.yml')],
      ...['--env-file', join(folder, 'site.env'), '--env-file', join(folder, 'images.env')],
      ...args,
    ])
  const inside = (command) => run(['exec', machine, 'sh', '-c', command])
  t.after(() => {
    spawnSync('docker', ['rm', '-f', '-v', machine, open, locked, shop])
    try {
      compose('--profile', 'tools', 'down', '--volumes', '--timeout', '5')
    } catch {
      // It never got as far as this.
    }
    rmSync(folder, { recursive: true, force: true })
  })
  const step = async (name, work) => {
    let failed
    await t.test(name, () => work().catch((err) => ((failed = err), Promise.reject(err))))
    if (failed) throw Error('Stopped at: ' + name)
  }

  let image = process.env.TC_FLEET_IMAGE
  if (!image) {
    image = 'campusweave:test'
    run(['build', '-q', '-f', 'infra/fleet/image/Dockerfile', '-t', image, '.'])
  }
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const releaseKey = publicKey.export({ format: 'pem', type: 'spki' })
  let release
  let owner
  const call = async (path, body) => {
    const answer = await fetch(`${portal}/api/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(owner ? { Authorization: 'Bearer ' + owner } : {}),
      },
      body: body && JSON.stringify(body),
    })
    const data = await answer.json()
    assert.ok(answer.ok, `${path}: ${JSON.stringify(data)}`)
    return data
  }

  await step('The company opens its portal', async () => {
    run(['run', '-d', '--name', open, '-p', '127.0.0.1:5056:5000', 'registry:2'])
    const tag = '127.0.0.1:5056/campus:1.0.0'
    execFileSync('docker', ['build', '-q', '-t', tag, '-'], {
      input: `FROM ${image}\nENV TC_RELEASE=1.0.0\n`,
    })
    // A registry that has just started may drop the first connection.
    for (let i = 0; spawnSync('docker', ['push', '-q', tag]).status !== 0; i++) {
      assert.ok(i < 10, 'The registry does not answer')
      await wait(1000)
    }
    const digest = JSON.parse(run(['inspect', '-f', '{{json .RepoDigests}}', tag]))
      .find((d) => d.startsWith('127.0.0.1:5056'))
      .split('@')[1]
    // A server knows the registry by one address. The portal's own machine uses another for the same image.
    const signed = (host) =>
      signRelease(
        {
          version: '1.0.0',
          commit: 'a'.repeat(40),
          image: `${host}/campus@${digest}`,
          migration: latest,
          oldest: latest,
          built: new Date().toISOString(),
          notes: '',
        },
        privateKey.export({ format: 'pem', type: 'pkcs8' }),
      )
    release = signed('127.0.0.1:5055')
    const driver = docker({ folder, project, status: 8197 })
    await driver.setup({ site: 'http://127.0.0.1', http: 8198, https: 8199, practice: true })
    const job = { id: 'portal', kind: 'Update', release: '1.0.0', ...signed('127.0.0.1:5056') }
    const told = []
    await createAgent({
      driver,
      store: fileStore(join(folder, 'state.json')),
      outcome: memoryStore(null),
      owner: { ask: async () => ({ job, apps: null }), tell: async (_, p) => told.push(p) },
      releaseKey,
    }).turn()
    assert.equal(told.at(-1).status, 'Done', told.at(-1).error)
    const tools = ['run', '--rm', '-T', 'tools', 'node']
    compose(...tools, 'tools/platform.mjs', 'setup', '--name', 'CampusWeave', '--owner', 'Neha')
    // The public release key, and a token for the registry that may only read.
    const token = randomBytes(12).toString('hex')
    const put = (name, text) => {
      writeFileSync(join(folder, 'home', name), text, { mode: 0o600 })
      chownSync(join(folder, 'home', name), 1000, 1000)
    }
    put('release.pub', releaseKey)
    put('registry.json', JSON.stringify({ host: '127.0.0.1:5055', user: 'reader', token }))
    const hash = run(['run', '--rm', 'caddy:2', 'caddy', 'hash-password', '--plaintext', token])
    run([
      ...['run', '-d', '--name', locked, '--network', project + '_campus', '--volumes-from', open],
      ...['-e', 'REGISTRY_AUTH=htpasswd', '-e', 'REGISTRY_AUTH_HTPASSWD_REALM=campus'],
      ...['-e', 'REGISTRY_AUTH_HTPASSWD_PATH=/users', '--entrypoint', 'sh', 'registry:2', '-c'],
      `echo 'reader:${hash}' > /users && exec registry serve /etc/docker/registry/config.yml`,
    ])
    const { login, password } = JSON.parse(
      readFileSync(join(folder, 'home/accounts.json'), 'utf8'),
    ).platform
    owner = (await call('login', { school: 'platform', login, password })).token
    await call('platform/fleet/releases', release)
    await call('platform/schools', {
      ...{ id: 'green', name: 'Green Valley School', code: 'GREEN', admin: 'Meera Iyer' },
      ...{ city: '', phone: '', email: '', planId: null, trialDays: 30 },
    })
  })

  const password = randomBytes(12).toString('hex')
  let address
  await step('Somebody rents an empty server', async () => {
    const context = mkdtempSync(join(tmpdir(), 'campus-ubuntu-'))
    writeFileSync(join(context, 'ca.pem'), proxy ? readFileSync(proxyCa) : '')
    writeFileSync(
      join(context, 'Dockerfile'),
      `FROM ubuntu:24.04
${
  proxy
    ? `COPY ca.pem /etc/ssl/certs/ca-certificates.crt
COPY ca.pem /usr/local/share/ca-certificates/proxy.crt
RUN sed -i 's|http://|https://|' /etc/apt/sources.list.d/ubuntu.sources
RUN echo 'Acquire::https::Proxy "${proxy}";' > /etc/apt/apt.conf.d/90proxy`
    : ''
}
RUN apt-get -q update && apt-get -q -y install systemd systemd-sysv openssh-server sudo iproute2 socat ca-certificates curl kmod iptables && rm -rf /var/lib/apt/lists/*
RUN id ubuntu || useradd -m ubuntu; usermod -aG sudo -s /bin/bash ubuntu
STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
`,
    )
    run(['build', '-q', ...(proxy ? ['--network', 'host'] : []), '-t', 'campus-ubuntu', context])
    rmSync(context, { recursive: true })
    run([
      ...['run', '-d', '--name', machine, '--privileged', '--network', project + '_campus'],
      ...[
        '--tmpfs',
        '/run',
        '--tmpfs',
        '/tmp',
        '-v',
        '/var/lib/docker',
        '-v',
        '/var/lib/containerd',
      ],
      'campus-ubuntu',
    ])
    for (
      let i = 0;
      !/running|degraded/.test(
        spawnSync('docker', ['exec', machine, 'systemctl', 'is-system-running'], {
          encoding: 'utf8',
        }).stdout,
      );
      i++
    ) {
      assert.ok(i < 60, 'The machine does not start')
      await wait(1000)
    }
    run(['exec', '-i', machine, 'chpasswd'], `ubuntu:${password}\n`)
    // The portal and the registry have https on the internet. Here the machine reaches them as itself.
    for (const [port, to] of [
      [8198, 'edge:80'],
      [5055, locked + ':5000'],
    ])
      run(
        [
          ...['exec', '-i', machine, 'sh', '-c'],
          `cat > /etc/systemd/system/way-${port}.service && systemctl enable -q --now way-${port}`,
        ],
        `[Service]\nExecStart=/usr/bin/socat TCP-LISTEN:${port},bind=127.0.0.1,fork,reuseaddr TCP:${to}\nRestart=always\nRestartSec=2\n[Install]\nWantedBy=multi-user.target\n`,
      )
    // Only for a network that looks into https, such as the one of a cloud session.
    if (proxy) {
      const { port, hostname } = new URL(proxy)
      const gateway = inside("ip route | awk '/^default/ { print $3 }'")
      run([
        ...['run', '-d', '--rm', '--network', 'host', '--name', machine + '-proxy'],
        ...['--entrypoint', 'socat', 'campus-ubuntu'],
        ...[`TCP-LISTEN:3128,bind=${gateway},fork,reuseaddr`, `TCP:${hostname}:${port}`],
      ])
      t.after(() => spawnSync('docker', ['rm', '-f', machine + '-proxy']))
      const url = `http://${gateway}:3128`
      const values = `http_proxy=${url}\nhttps_proxy=${url}\nno_proxy=127.0.0.1,localhost\nNO_PROXY=127.0.0.1,localhost\n`
      run(['exec', '-i', machine, 'sh', '-c', 'cat >> /etc/environment'], values)
      run(
        ['exec', '-i', machine, 'sh', '-c', 'cat > /etc/apt/apt.conf.d/90proxy'],
        `Acquire::https::Proxy "${url}";\n`,
      )
      run(
        [
          ...['exec', '-i', machine, 'sh', '-c'],
          'mkdir -p /etc/systemd/system/docker.service.d && cat > /etc/systemd/system/docker.service.d/proxy.conf',
        ],
        `[Service]\nEnvironmentFile=/etc/environment\n`,
      )
    }
    if (identityImage) inside(`echo IDENTITY_IMAGE=${identityImage} >> /etc/environment`)
    address = run([
      ...['inspect', '-f', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', machine],
    ])
  })

  const id = randomUUID()
  const seen = async () => (await call('platform/fleet')).servers.find((s) => s.id === id)
  await step('One form in the portal sets it up', async () => {
    const connection = {
      ...{ host: address, port: 22, user: 'ubuntu', password: 'wrong' },
      ...{ privateKey: '', passphrase: '' },
    }
    await call('platform/fleet/setups', {
      ...{ id, name: 'Green server', environment: 'Live', address: site, school: 'green' },
      ...{ admin: 'Meera Iyer', apps: ['ERP', 'Portal'], release: '1.0.0' },
      ...{ privateCertificate: true, connection },
    })
    const until = async (test, minutes) => {
      for (const end = Date.now() + minutes * 60000; ; await wait(2000)) {
        const now = await seen()
        if (test(now)) return now
        assert.ok(Date.now() < end, 'Still ' + JSON.stringify(now.setup))
      }
    }
    const refused = await until((s) => s.setup.status !== 'Connecting', 1)
    assert.match(refused.setup.error, /refused this user/)
    await call('platform/fleet/setups/' + id, { connection: { ...connection, password } })
    const begun = Date.now()
    const joined = await until((s) => s.setup.status !== 'Connecting', 12)
    if (joined.setup.status === 'Failed')
      console.error(inside('tail -n 60 /opt/campusweave/install.log; docker ps -a').slice(-6000))
    assert.equal(joined.setup.status, 'Connected', joined.setup.error)
    t.diagnostic(`joined after ${Math.round((Date.now() - begun) / 1000)} seconds`)
    const job = async () => {
      const { rollouts } = await call('platform/fleet')
      return rollouts.find((r) => r.id === joined.setup.rollout).jobs[0]
    }
    let end
    await until(() => true, 1)
    for (const limit = Date.now() + 12 * 60000; ; await wait(3000)) {
      end = await job()
      if (['Done', 'Failed'].includes(end.status)) break
      assert.ok(Date.now() < limit, 'Still ' + JSON.stringify(end))
    }
    if (end.status === 'Failed')
      console.error(inside('journalctl --no-pager -u campusweave-agent -n 80').slice(-8000))
    assert.equal(end.status, 'Done', end.error)
    t.diagnostic(`open after ${Math.round((Date.now() - begun) / 1000)} seconds`)
    const now = await seen()
    assert.deepEqual([now.release, now.state, now.running], ['1.0.0', 'Online', ['ERP', 'Portal']])
    // The password of the server and the token of the registry stay nowhere on it.
    const { token } = JSON.parse(readFileSync(join(folder, 'home/registry.json'), 'utf8'))
    for (const secret of [password, token])
      assert.equal(
        inside(`grep -rlF ${secret} /opt /root /home /etc /var/log 2>/dev/null || true`),
        '',
      )
  })

  await step('The first administrator signs in on the new server', async () => {
    const ca = inside('cat /opt/campusweave/home/ca.pem')
    const jar = new Map()
    const visit = (url, form) =>
      new Promise((done, fail) => {
        const { hostname, pathname, search } = new URL(url, site)
        assert.equal(hostname, 'green.school.test')
        const body = form && new URLSearchParams(form).toString()
        const asked = request(
          {
            ...{ host: address, servername: hostname, ca, path: pathname + search },
            method: body ? 'POST' : 'GET',
            headers: {
              ...{ host: hostname, cookie: [...jar].map((x) => x.join('=')).join('; ') },
              ...(body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
            },
          },
          async (answer) => {
            for (const line of answer.headers['set-cookie'] ?? []) {
              const [name, ...value] = line.split(';')[0].split('=')
              jar.set(name, value.join('='))
            }
            let text = ''
            for await (const part of answer) text += part
            done({ status: answer.statusCode, to: answer.headers.location, text })
          },
        )
        asked.on('error', fail)
        asked.end(body)
      })
    const { login, password: first } = await call(`platform/fleet/setups/${id}/account`, {})
    assert.equal(login, 'staff-green@green')
    let answer = await visit('/api/auth/oidc/login?return=/')
    let asked = 0
    for (let i = 0; i < 12 && !(answer.to && new URL(answer.to, site).pathname === '/'); i++) {
      if (answer.to) {
        answer = await visit(answer.to)
        continue
      }
      const action = /action="([^"]+)"/.exec(answer.text)?.[1].replaceAll('&amp;', '&')
      assert.ok(action && asked++ < 2, answer.status + answer.text.slice(0, 1500))
      const next = 'A new passphrase 42!'
      answer = await visit(
        action,
        /name="password-new"/.test(answer.text)
          ? { 'password-new': next, 'password-confirm': next }
          : { username: login, password: first, credentialId: '' },
      )
    }
    assert.equal(asked, 2, 'A first password has to be changed')
    const home = await visit('/api/workspace')
    assert.equal(home.status, 200, home.text.slice(0, 500))
    const { permissions } = JSON.parse(home.text)
    assert.deepEqual(permissions.installed, ['ERP', 'Portal'])
    // What the school did not take is not there, and the console of the sign-in is not public.
    assert.equal((await visit('/lms')).to && new URL((await visit('/lms')).to, site).pathname, '/')
    assert.equal((await visit('/identity/admin/')).status, 404)
    // The code of the school leads the phone app to the new server.
    const found = await fetch(portal + '/api/public/schools/GREEN').then((r) => r.json())
    assert.equal(found.server, site)
  })

  await step('It comes back by itself after a restart', async () => {
    const before = (await seen()).seen
    run(['restart', '-t', '60', machine])
    for (const end = Date.now() + 5 * 60000; ; await wait(3000)) {
      const now = await seen()
      if (now.seen > before && now.state === 'Online' && Date.now() - Date.parse(now.seen) < 40000)
        break
      if (Date.now() > end) assert.fail(JSON.stringify(now))
    }
  })

  await step('The school and its sign-in go back to a moment before a mistake', async () => {
    const keys = { accessKey: 'AKIAEXAMPLE', secretKey: 'wJalr/XUtnFEMI+K7MDENG=' }
    const config = {
      identities: [
        { name: 'school', actions: ['Admin', 'Read', 'Write', 'List'], credentials: [keys] },
      ],
    }
    run([
      ...['run', '-d', '--name', shop, '--network', project + '_campus', '--entrypoint', 'sh'],
      ...['chrislusf/seaweedfs:4.60', '-c'],
      `echo '${JSON.stringify(config)}' > /store.json && exec weed server -s3 -s3.config=/store.json -dir=/data -ip.bind=0.0.0.0 -volume.max=20 -master.volumeSizeLimitMB=256`,
    ])
    const make = 's3.bucket.create -name school-backups\ns3.bucket.list\n'
    for (
      let i = 0;
      !/school-backups/.test(
        spawnSync('docker', ['exec', '-i', shop, 'weed', 'shell'], {
          input: make,
          encoding: 'utf8',
        }).stdout,
      );
      i++
    ) {
      assert.ok(i < 60, 'The store does not start')
      await wait(1000)
    }
    const ip = run([
      ...['inspect', '-f', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', shop],
    ])
    const settings = {
      ...{ endpoint: `http://${ip}:8333`, region: 'us-east-1', bucket: 'school-backups', ...keys },
      ...{ prefix: 'campusweave/green-1', encryptionKey: randomBytes(32).toString('hex') },
      keepDays: 7,
    }
    // The portal gives these settings to the agent. It takes only stores with https, so the test does it here.
    inside('systemctl stop campusweave-agent')
    run(
      [
        ...['exec', '-i', machine, '/opt/campusweave-agent/node', '--input-type=module', '-'],
        JSON.stringify({ revision: randomUUID(), settings }),
      ],
      `const { docker } = await import('/opt/campusweave-agent/agent/docker.mjs')
       const driver = docker({ folder: '/opt/campusweave' })
       await driver.keep(JSON.parse(process.argv[2]))
       await driver.tend()
       const { copies } = await driver.health()
       if (!copies.last) throw Error(copies.problem)`,
    )
    const sql = (database, query) =>
      run(
        [
          ...['exec', '-i', machine, 'docker', 'exec', '-i', 'campusweave-database-1'],
          ...['psql', '-U', 'tc_owner', '-d', database, '-Atq'],
        ],
        query,
      )
    const passwords = sql('identity', 'SELECT count(*) FROM credential')
    assert.ok(Number(passwords) > 0)
    await wait(1500)
    const time = new Date().toISOString()
    await wait(1500)
    sql('identity', 'DELETE FROM credential')
    sql('postgres', `UPDATE campus.schools SET name='Wrong name' WHERE id='green'`)
    sql('postgres', 'SELECT pg_switch_wal()')
    await wait(4000)
    const said = inside(
      `set -a; . /etc/environment; /opt/campusweave-agent/node /opt/campusweave-agent/agent/agent.mjs restore --folder /opt/campusweave --time ${time} --replace 2>&1 || true`,
    )
    assert.match(said, /last change is from 20\S+Z[^]*The school is open again/)
    assert.equal(sql('identity', 'SELECT count(*) FROM credential'), passwords)
    assert.equal(
      sql('postgres', `SELECT name FROM campus.schools WHERE id='green'`),
      'Green Valley School',
    )
    const realm = `curl -sk -o /dev/null -w '%{http_code}' --resolve green.school.test:443:127.0.0.1 ${site}/identity/realms/totalcampus`
    assert.equal(inside(realm), '200')
    assert.equal(inside('systemctl is-active campusweave-agent'), 'active')
  })
})
