// Puts the built phone app into this server's files, so it opens at /m.
import { cpSync, rmSync } from 'node:fs'

rmSync('public/m', { recursive: true, force: true })
cpSync('../mobile/dist', 'public/m', { recursive: true })
