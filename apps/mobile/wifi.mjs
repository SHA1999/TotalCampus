// Starts Expo so that a phone on the same Wi-Fi also reaches the demo on this computer.
// An iPhone needs this, because it has no `adb reverse`. Use it on a network you trust.
import { spawnSync } from 'node:child_process'

const { status } = spawnSync('pnpm start --lan', {
  shell: true,
  stdio: 'inherit',
  env: { ...process.env, TC_APP_WIFI: '1' },
})
process.exitCode = status ?? 1
