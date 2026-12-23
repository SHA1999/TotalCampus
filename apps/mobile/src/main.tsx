import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/figtree'
import '@campus/ui/styles.css'
import '@campus/workspace/styles.css'
import './screens/mobile.css'
import './start/start.css'
import { Start } from './start/Start'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Start />
  </StrictMode>,
)
