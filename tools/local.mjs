// Runs the demo with the built-in sign-in, for work without Docker. Same data, no Keycloak.
import { spawnSync } from 'node:child_process'

const { status } = spawnSync('pnpm dev', {
  shell: true,
  stdio: 'inherit',
  env: { ...process.env, TC_AUTH: 'local' },
})
process.exitCode = status ?? 1
