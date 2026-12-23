import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import app from './package.json' with { type: 'json' }

// The shared packages are written for Next.js, where a picture is an object with its address in `src`.
const pictures: Plugin = {
  name: 'campus-pictures',
  enforce: 'pre',
  load(id) {
    if (id.endsWith('.svg'))
      return `import src from ${JSON.stringify(id + '?url')}\nexport default { src }`
  },
}

// Two builds of the same screens. `dist` is the page at /m of the website. `dist-app` goes inside
// the Android and iPhone app, which starts from its own files and asks for a school code.
export default defineConfig(({ mode }) => {
  const installed = mode === 'app'
  return {
    base: installed ? '/' : '/m/',
    plugins: [pictures, react()],
    build: { outDir: installed ? 'dist-app' : 'dist', emptyOutDir: true },
    define: {
      'import.meta.env.INSTALLED': JSON.stringify(installed),
      'import.meta.env.VERSION': JSON.stringify(app.version),
      // The server that holds the school directory. A store build must name the public one.
      'import.meta.env.HOME_SERVER': JSON.stringify(
        process.env.TC_APP_SERVER || 'http://127.0.0.1:3000',
      ),
      // Test builds can be pointed at another server from the school code screen.
      'import.meta.env.TEST_BUILD': JSON.stringify(process.env.TC_APP_RELEASE !== '1'),
    },
  }
})
